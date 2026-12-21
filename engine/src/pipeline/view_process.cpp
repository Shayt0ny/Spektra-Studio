#include "view_process.hpp"
#include "local_masks.hpp"
#include "watermarks.hpp"
#include "instant_paper.hpp"
#include "blur.hpp"
#include "material_detail.hpp"
#include "cpu_output.hpp"
#include "creative_lut.hpp"
#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <stdexcept>
#include <atomic>

namespace spk::view {
namespace {
using Clock = std::chrono::steady_clock;
using gpu::Arg;
double ms(Clock::time_point t) { return std::chrono::duration<double,std::milli>(Clock::now()-t).count(); }
double number(const Json& o, const char* key, double fallback, double lo, double hi) {
    const auto& v=o.at(key);
    if(v.is_null()) return fallback;
    if(!v.is_number() || !std::isfinite(v.as_double()) || v.as_double()<lo || v.as_double()>hi)
        throw std::runtime_error(std::string("view: invalid ")+key);
    return v.as_double();
}
std::vector<std::array<double,2>> points(const Json& j) {
    if(j.is_null()) return {{0,0},{1,1}};
    const auto& a=j.at("points");
    if(!a.is_array() || a.items().size()<2 || a.items().size()>256) throw std::runtime_error("view: invalid curve points");
    std::vector<std::array<double,2>> p;
    for(const auto& q:a.items()) {
        if(!q.is_array()||q.items().size()!=2)throw std::runtime_error("view: invalid curve point");
        double x=q.items()[0].as_double(-1),y=q.items()[1].as_double(-1);
        if(!std::isfinite(x)||!std::isfinite(y)||x<0||x>1||y<0||y>1||(!p.empty()&&x<=p.back()[0]))
            throw std::runtime_error("view: curve points must increase within 0..1");
        p.push_back({x,y});
    }
    return p;
}
// Fritsch-Carlson, shared behaviour with CurveMath.swift/adjustments.ts.
double curve(const std::vector<std::array<double,2>>& p,double x) {
    size_t n=p.size(); if(x<=p.front()[0])return p.front()[1]; if(x>=p.back()[0])return p.back()[1];
    std::vector<double> d(n-1),m(n);
    for(size_t i=0;i+1<n;++i)d[i]=(p[i+1][1]-p[i][1])/std::max(p[i+1][0]-p[i][0],1e-6);
    m[0]=d[0];m[n-1]=d[n-2];
    for(size_t i=1;i+1<n;++i)m[i]=d[i-1]*d[i]<=0?0:(d[i-1]+d[i])/2;
    for(size_t i=0;i+1<n;++i)if(d[i]!=0){double a=m[i]/d[i],b=m[i+1]/d[i],s=a*a+b*b;if(s>9){double t=3/std::sqrt(s);m[i]=t*a*d[i];m[i+1]=t*b*d[i];}}
    size_t i=0;while(i<n-2&&x>p[i+1][0])++i;
    double h=std::max(p[i+1][0]-p[i][0],1e-6),t=(x-p[i][0])/h,t2=t*t,t3=t2*t;
    return std::clamp((2*t3-3*t2+1)*p[i][1]+(t3-2*t2+t)*h*m[i]+(-2*t3+3*t2)*p[i+1][1]+(t3-t2)*h*m[i+1],0.0,1.0);
}
Image allocate(gpu::Gpu* gpu,uint32_t w,uint32_t h,std::string& error) {
    Image out;out.w=w;out.h=h;out.c=3;out.buf=gpu->alloc(out.bytes(),error);return out;
}
bool resample(gpu::Gpu* gpu,Image& current,uint32_t w,uint32_t h,const float* geo,uint32_t turns,uint32_t flips,std::string& error) {
    Image next=allocate(gpu,w,h,error);if(!next.valid())return false;
    uint32_t meta[]={current.w,current.h,w,h,turns,flips};
    if(!gpu->dispatch("spk_view_geometry",{Arg::buf(current.buf),Arg::inline_bytes(geo,7),Arg::inline_bytes(meta,6),Arg::buf(next.buf)},next.pixels(),error)||!gpu->flush(error))return false;
    current=std::move(next);return true;
}
bool compose_instant(gpu::Gpu* gpu,Image& current,const InstantPaper& paper,uint32_t w,uint32_t h,
                     bool border,bool prepare_linear,bool prepared_window,std::string& error){
    Image next=allocate(gpu,w,h,error);if(!next.valid())return false;
    const float empty[4]={0,0,0,0};
    auto ink=prepare_linear?gpu->upload(empty,sizeof(empty),error):gpu->upload(paper.ink.data(),paper.ink.size()*sizeof(float),error);
    if(!ink)return false;
    const float p[]={float(paper.width),float(paper.height),float(paper.x),float(paper.y),float(paper.image_w),float(paper.image_h),
        float(paper.ink_x),float(paper.ink_y),float(paper.ink_width),float(paper.ink_height),!prepare_linear&&paper.allow_image?1.f:0.f,
        prepared_window?.5f:float(paper.center_x),prepared_window?.5f:float(paper.center_y),prepared_window?1.f:float(paper.zoom),
        prepared_window?0.f:float(paper.turns),!prepared_window&&paper.flip_h?1.f:0.f,paper.polaroid?1.f:0.f,
        border?1.f:0.f,prepare_linear?1.f:0.f,prepared_window?1.f:0.f};
    const uint32_t n[]={current.w,current.h,w,h,prepare_linear?1u:paper.ink_w,prepare_linear?1u:paper.ink_h};
    if(!gpu->dispatch("spk_view_instant_paper",{Arg::buf(current.buf),Arg::inline_bytes(p,20),Arg::inline_bytes(n,6),Arg::buf(ink),Arg::buf(next.buf)},next.pixels(),error)||!gpu->flush(error))return false;
    current=std::move(next);return true;
}
std::vector<float> floats(const Json& j,size_t n) {
    if(!j.is_array()||j.items().size()!=n)throw std::runtime_error("view: invalid output transform table");
    std::vector<float> v;v.reserve(n);for(const auto& x:j.items())v.push_back(float(x.as_double()));return v;
}
}

bool process(gpu::Gpu* gpu,const Image& print,const Request& req,const Json& transform,
             const float* cmax,uint32_t cmax_count,Result& result,std::string& error,
             const gpu::BufferRef& di_lut,uint32_t di_lut_size,Image* device_output,
             double grain_chroma_finish) {
    const auto started=Clock::now();
    result.output_processor=req.cpu_output||gpu->is_cpu()?"cpu":"gpu";
    result.output_device=req.cpu_output&&!gpu->is_cpu()?"CPU (FP64 colour output)":gpu->device_name();
    try {
        if(!print.valid()||(print.c!=2&&print.c!=3)){error="view: expected device RGBA16 or encoded RGB float input";return false;}
        if(print.c==3&&di_lut){error="view: DI lookup requires packed negative codes";return false;}
        if(req.output_channels!=3&&req.output_channels!=4){error="view: output_channels must be 3 or 4";return false;}
        if(device_output&&(!req.rgba16||req.output_channels!=4||req.proof_long_edge)){error="view: device output requires RGBA16";return false;}
        if(!req.adjustments.is_object()||!req.geometry.is_object()){error="view: adjustments and geometry must be objects";return false;}
        const Json& a=req.adjustments;std::array<float,36> u{};
        u[0]=a.at("enabled").as_bool(true)?1.f:0.f;
        double t=number(a,"temperature",0,-100,100)/100,g=number(a,"tint",0,-100,100)/100;
        u[1]=float(1+.18*t);u[2]=float(1-.12*g);u[3]=float(1-.18*t);
        u[4]=float(std::pow(2.,number(a,"exposure",0,-20,20)));
        const char* scalars[]={"contrast","brightness","saturation","highlights","shadows","blackPoint","whitePoint"};
        for(size_t i=0;i<7;++i)u[5+i]=float(number(a,scalars[i],0,-100,100)/100);
        u[7]+=1;u[12]=.3857f;
        u[35]=float(number(a,"vibrance",0,-100,100)/100);
        const auto& cast=a.at("castRemoval");
        u[32]=u[33]=u[34]=1;
        if(!cast.is_null()&&!cast.is_object())throw std::runtime_error("view: invalid castRemoval");
        if(cast.at("enabled").as_bool(false)) {
            double amount=number(cast,"amount",100,0,100)/100;
            double density[]={number(cast,"red",0,-.3,.3),number(cast,"green",0,-.3,.3),number(cast,"blue",0,-.3,.3)};
            double mean=(density[0]+density[1]+density[2])/3;
            for(unsigned c=0;c<3;++c)u[32+c]=float(std::pow(10.,(density[c]-mean)*amount));
        }
        u[13]=float(number(a.at("vignette"),"amount",0,-100,100)/100);
        u[14]=float(number(a.at("vignette"),"midpoint",50,0,100)/100);
        const char* zones[]={"master","shadows","midtones","highlights"};
        constexpr double pi=3.14159265358979323846;
        for(size_t z=0;z<4;++z){const Json& q=a.at("colorBalance").at(zones[z]);double hue=number(q,"hue",0,-360,360)*pi/180,s=number(q,"saturation",0,-1,1)*.25;
            for(size_t c=0;c<3;++c)u[16+z*3+c]=float(std::cos(hue-2*pi*c/3)*s);
            u[28+z]=float(number(q,"luminance",0,-1,1)*.25);
        }
        std::array<float,1280> table{};const char* channels[]={"rgb","luma","red","green","blue"};
        for(size_t row=0;row<5;++row){auto p=points(a.at("curves").at(channels[row]));
            if(p.size()!=2||p[0]!=std::array<double,2>{0,0}||p[1]!=std::array<double,2>{1,1})u[15]=1;
            for(size_t x=0;x<256;++x)table[row*256+x]=float(curve(p,double(x)/255));
        }
        const Json& geom=req.geometry;const Json& crop=geom.at("crop");
        double x=number(crop,"x",0,0,1),y=number(crop,"y",0,0,1),cw=number(crop,"width",1,1e-9,1),ch=number(crop,"height",1,1e-9,1);
        if(x+cw>1.000001||y+ch>1.000001){error="view: crop extends outside source";return false;}
        double angle=number(geom,"angle",0,-45,45)*pi/180;
        int tr=int(number(geom,"quarterTurns",0,-1000,1000));uint32_t turns=uint32_t((tr%4+4)%4),flips=(geom.at("flipH").as_bool()?1u:0u)|(geom.at("flipV").as_bool()?2u:0u);
        uint32_t w=std::max(1u,uint32_t(std::lround(cw*print.w))),h=std::max(1u,uint32_t(std::lround(ch*print.h)));
        if(turns%2)std::swap(w,h);
        const auto paper=prepare_instant_paper(req.instant_stock,req.adjustments.at("instantNotes"),w,h,req.instant_palette,req.adjustments.at("instantFraming"),req.adjustments.at("instantOutput"));
        const auto material=prepare_material_detail(req.material_stock,req.adjustments.at("materialDetail"));
        if(material.active()&&(!std::isfinite(req.material_mm_per_pixel)||req.material_mm_per_pixel<=0))throw std::runtime_error("view: missing trusted material pixel scale");
        uint32_t surface_w=print.w,surface_h=print.h;
        const auto masks=prepare_local_masks(a.at("localMasks"),print.w,print.h);
        std::array<float,26> detail{}; bool has_detail=false;
        const char* bands[]={"red","orange","yellow","green","aqua","blue","purple","magenta"};
        if(!a.at("hsl").is_null()&&!a.at("hsl").is_object())throw std::runtime_error("view: HSL must be an object");
        for(size_t i=0;i<8;i++){
            const auto& b=a.at("hsl").at(bands[i]);
            if(!b.is_null()&&!b.is_object())throw std::runtime_error("view: HSL band must be an object");
            detail[3*i]=float(number(b,"hue",0,-30,30));
            detail[3*i+1]=float(number(b,"saturation",0,-100,100)/100);
            detail[3*i+2]=float(number(b,"luminance",0,-100,100)/100);
        }
        detail[24]=float(number(a,"texture",0,-100,100)/100);detail[25]=float(number(a,"clarity",0,-100,100)/100);
        for(float v:detail)has_detail|=v!=0;
        const auto creative_lut=prepare_creative_lut(a.at("creativeLut"));
        // All request validation precedes any GPU operation.
        Image current=allocate(gpu,print.w,print.h,error);if(!current.valid())return false;
        {
            auto curves=gpu->upload(table.data(),sizeof(table),error);if(!curves)return false;
            uint32_t gm[]={uint32_t(print.pixels()),print.w,print.h,di_lut_size};
            std::vector<Arg> grade_args={Arg::buf(print.buf),Arg::inline_bytes(u.data(),u.size()),Arg::buf(curves),Arg::inline_bytes(gm,di_lut?4:3),Arg::buf(current.buf)};
            if(di_lut)grade_args.push_back(Arg::buf(di_lut));
            const char* grade_kernel=di_lut?"spk_view_grade_di":print.c==3?"spk_view_grade_float":"spk_view_grade";
            if(!gpu->dispatch(grade_kernel,grade_args,print.pixels(),error)||!gpu->flush(error))return false;
            // Args borrow raw pointers; end their scope and release the curve
            // table only after the dispatch that uses them has completed.
        }
        if(u[0]!=0 && has_detail){
            Image next=allocate(gpu,current.w,current.h,error);if(!next.valid())return false;
            auto config=gpu->upload(detail.data(),sizeof(detail),error);if(!config)return false;
            const uint32_t dm[]={uint32_t(current.pixels()),current.w,current.h};
            if(!gpu->dispatch("spk_view_detail",{Arg::buf(current.buf),Arg::buf(config),Arg::inline_bytes(dm,3),Arg::buf(next.buf)},current.pixels(),error)||!gpu->flush(error))return false;
            current=std::move(next);
        }
        if(u[0]!=0 && !apply_local_masks(gpu,current,masks,error))return false;
        if(u[0]!=0 && (u[32]!=1||u[33]!=1||u[34]!=1)){
            Image next=allocate(gpu,current.w,current.h,error);if(!next.valid())return false;
            const uint32_t count=uint32_t(current.pixels());
            if(!gpu->dispatch("spk_view_cast",{Arg::buf(current.buf),Arg::inline_bytes(u.data()+32,3),Arg::inline_bytes(&count,1),Arg::buf(next.buf)},current.pixels(),error)||!gpu->flush(error))return false;
            current=std::move(next);
        }
        if(u[0]!=0 && creative_lut.active()){
            Image next=allocate(gpu,current.w,current.h,error);if(!next.valid())return false;
            auto table=gpu->upload_f32(creative_lut.table.data(),creative_lut.table.size(),error);if(!table)return false;
            auto config=gpu->upload_f32(creative_lut.config.data(),creative_lut.config.size(),error);if(!config)return false;
            const uint32_t n[]={uint32_t(current.pixels()),creative_lut.size,creative_lut.dimensions};
            if(!gpu->dispatch("spk_view_creative_lut",{Arg::buf(current.buf),Arg::buf(config),Arg::buf(table),Arg::inline_bytes(n,3),Arg::buf(next.buf)},current.pixels(),error)||!gpu->flush(error))return false;
            current=std::move(next);
        }
        if(grain_chroma_finish>0){
            Image horizontal=allocate(gpu,current.w,current.h,error);if(!horizontal.valid())return false;
            const float config[]={float(std::clamp(grain_chroma_finish,0.0,1.0)),0.f};
            for(uint32_t axis=0;axis<2;++axis){
                const uint32_t n[]={uint32_t(current.pixels()),current.w,current.h,axis};
                const Image& input=axis==0?current:horizontal;
                Image& output=axis==0?horizontal:current;
                if(!gpu->dispatch("spk_view_grain_chroma",{Arg::buf(input.buf),Arg::inline_bytes(config,2),
                    Arg::inline_bytes(n,4),Arg::buf(output.buf)},current.pixels(),error)||!gpu->flush(error))return false;
            }
        }
        bool geometry=x!=0||y!=0||cw!=1||ch!=1||angle!=0||turns!=0||flips!=0;
        if(geometry){float p[]={float(x+cw/2),float(y+ch/2),float(cw),float(ch),float(std::cos(angle)),float(std::sin(angle)),float(print.h)/print.w};
            if(!resample(gpu,current,w,h,p,turns,flips,error))return false;}
        if(material.active()&&(material.mtf||material.resolution<std::max(current.w,current.h))){
            const uint32_t original_w=current.w,original_h=current.h;
            // The scale comes from the actual current film tier, not print-paper
            // dimensions or the final export's requested pixel count.
            InstantPaper map;map.image_w=current.w*req.material_mm_per_pixel;map.image_h=current.h*req.material_mm_per_pixel;
            map.width=map.image_w;map.height=map.image_h;map.ppm=1/req.material_mm_per_pixel;
            double ppm=material.mtf?std::min(map.ppm,128.):map.ppm;
            if(material.resolution)ppm=std::min(ppm,material.resolution/std::max(map.image_w,map.image_h));
            const uint32_t fw=std::max(1u,uint32_t(std::lround(map.image_w*ppm))),fh=std::max(1u,uint32_t(std::lround(map.image_h*ppm)));
            if(!compose_instant(gpu,current,map,fw,fh,false,true,false,error))return false;
            if(material.mtf){
                const auto* response=material_response(req.material_stock);std::vector<Blur::Component> psf;
                const double pitch=std::sqrt(double(fw)*fh/(map.image_w*map.image_h));
                for(size_t j=0;j<3;++j){Blur::Component c;for(int k=0;k<3;++k){c.weight[k]=response->weight[j];c.sigma[k]=response->sigma_mm[j]*pitch;}psf.push_back(c);}
                Image filtered;Blur blur(gpu);if(!blur.mixture(current,psf,filtered,error))return false;current=std::move(filtered);
            }
            if(!compose_instant(gpu,current,map,original_w,original_h,false,false,true,error))return false;
        }
        if(paper.active){
            const bool finish=paper.mtf||(paper.resolution>0&&paper.resolution<std::max(paper.image_w,paper.image_h)*paper.ppm/paper.zoom-.5);
            if(finish){
                // Only the selected image window is filtered. Work at bounded
                // physical sampling; output dimensions, paper and ink stay sharp.
                double ppm=paper.ppm/paper.zoom;
                if(paper.mtf)ppm=std::min(ppm,32.);
                if(paper.resolution)ppm=std::min(ppm,paper.resolution/std::max(paper.image_w,paper.image_h));
                const uint32_t fw=std::max(1u,uint32_t(std::lround(paper.image_w*ppm))),fh=std::max(1u,uint32_t(std::lround(paper.image_h*ppm)));
                if(!compose_instant(gpu,current,paper,fw,fh,false,true,false,error))return false;
                if(paper.mtf){
                    // Pre-2008 T-600 sheet p.3, 0..3 lp/mm coarse vector readings.
                    // Two-Gaussian MTF fit, max abs residual .0081. Higher
                    // frequencies are extrapolated, not measured modern 600.
                    const double pitch=std::sqrt(double(fw)*fh/(paper.image_w*paper.image_h));
                    std::vector<Blur::Component> psf;
                    for(auto pair:{std::pair<double,double>{.746956,.061629},{.253044,.197801}}){
                        Blur::Component c;for(int k=0;k<3;++k){c.weight[k]=pair.first;c.sigma[k]=pair.second*pitch;}psf.push_back(c);
                    }
                    Image softened;Blur blur(gpu);
                    if(!blur.mixture(current,psf,softened,error))return false;
                    current=std::move(softened);
                }
            }
            if(!compose_instant(gpu,current,paper,paper.w,paper.h,paper.border,false,finish,error))return false;
            w=paper.w;h=paper.h;surface_w=w;surface_h=h;
        }
        uint32_t edge=std::max(w,h);
        if(req.long_edge&&req.long_edge<edge){double s=double(req.long_edge)/edge;w=std::max(1u,uint32_t(std::lround(w*s)));h=std::max(1u,uint32_t(std::lround(h*s)));
            const float p[]={.5f,.5f,1,1,1,0,float(current.h)/current.w};
            if(!resample(gpu,current,w,h,p,0,0,error))return false;}
        if(!watermarks::apply(gpu,current,a.at("watermarks"),Mat3::from_row_major(req.watermark_matrix.data()),false,error))return false;
        auto stats=gpu->alloc_zeroed(12,error);if(!stats)return false;
        uint32_t cpu_stats[3]{};
        if(req.cpu_output){
            if(!req.export_intent||device_output){error="CPU output is available only for file/proof colour processing";return false;}
            CpuOutput output(transform,cmax,cmax_count,true);
            const uint32_t bits=req.rgba16?16:8,channels=req.proof_long_edge?3:req.output_channels;
            if(!req.proof_long_edge)result.pixels.resize(size_t(w)*h*channels*(bits/8));
            constexpr size_t tile_pixels=16384;
            std::vector<double> tile(std::min(size_t(w)*h,tile_pixels)*3);
            auto read_started=Clock::now();double read_ms=0;
            for(size_t start=0;start<size_t(w)*h;start+=tile_pixels){
                if(req.cancelled&&req.cancelled()){error="CPU output cancelled";return false;}
                const size_t n=std::min(tile_pixels,size_t(w)*h-start);read_started=Clock::now();
                if(!gpu->read_f64_range(current.buf.get(),start*3,n*3,tile.data(),error))return false;
                read_ms+=ms(read_started);
                std::atomic<uint32_t> moved{0},clipped{0},outside{0};
                gpu->parallel_for_cpu(n,[&](size_t first,size_t last){
                  uint32_t local_moved=0,local_clipped=0,local_outside=0;
                  for(size_t p=first;p<last;p++){
                    double c[3];const auto counts=output.pixel(tile.data()+p*3,c);
                    local_moved+=counts.moved;local_clipped+=counts.clipped;local_outside+=counts.outside;
                    for(size_t ch=0;ch<channels;ch++){
                        const uint16_t code=ch<3?CpuOutput::code16(c[ch]):65535;
                        if(req.proof_long_edge)tile[p*3+ch]=bits==16?double(code)/65535:double(CpuOutput::code8(code))/255;
                        else {const size_t at=((start+p)*channels+ch)*(bits/8);if(bits==16){result.pixels[at]=uint8_t(code);result.pixels[at+1]=uint8_t(code>>8);}else result.pixels[at]=CpuOutput::code8(code);}
                    }
                  }
                  moved.fetch_add(local_moved,std::memory_order_relaxed);
                  clipped.fetch_add(local_clipped,std::memory_order_relaxed);
                  outside.fetch_add(local_outside,std::memory_order_relaxed);
                });
                cpu_stats[0]+=moved.load();cpu_stats[1]+=clipped.load();cpu_stats[2]+=outside.load();
                if(req.proof_long_edge){
                    auto upload=gpu->upload_f32(tile.data(),n*3,error);if(!upload)return false;
                    if(!gpu->copy(current.buf.get(),start*12,upload.get(),0,n*12,error))return false;
                }
                if(req.progress)req.progress(.75+.24*double(start+n)/(size_t(w)*h),"colour");
            }
            result.file_width=w;result.file_height=h;
            if(!req.proof_long_edge){
                const size_t finished=current.bytes();current={};stats.reset();
                if(!gpu->trim_idle_for_phase(finished,0,error))return false;
                result.post_ms=ms(started)-read_ms;result.readback_ms=read_ms;
                result.width=w;result.height=h;result.source_width=surface_w;result.source_height=surface_h;return true;
            }
        }
        uint32_t encode_mode=4;
        auto convert=[&](const Json& transform,bool compress)->bool {
        const bool identity=transform.at("source_color_space").as_string()==transform.at("target_color_space").as_string();
        encode_mode=4;
        if(!identity||(compress&&transform.at("gamut_compress").at("algorithm").as_string()=="cam16ucs")){
            Image next=allocate(gpu,w,h,error);if(!next.valid())return false;
            uint32_t dm[]={uint32_t(current.elements()),uint32_t(transform.at("source_cctf_mode").as_int())};
            if(!gpu->dispatch("spk_cctf_decode",{Arg::buf(current.buf),Arg::inline_bytes(dm,2),Arg::buf(next.buf)},current.elements(),error)||!gpu->flush(error))return false;
            current=std::move(next);next=allocate(gpu,w,h,error);if(!next.valid())return false;
            auto row=floats(transform.at("matrix"),9);std::array<float,9> transpose{};
            for(size_t r=0;r<3;++r)for(size_t c=0;c<3;++c)transpose[r*3+c]=row[c*3+r];
            uint32_t count=uint32_t(current.pixels());
            if(!gpu->dispatch("spk_matmul3",{Arg::buf(current.buf),Arg::inline_bytes(transpose.data(),9),Arg::inline_bytes(&count,1),Arg::buf(next.buf)},count,error)||!gpu->flush(error))return false;
            current=std::move(next);
            const Json& gc=transform.at("gamut_compress");
            if(compress&&gc.at("algorithm").as_string()=="cam16ucs"){
                uint32_t rows=uint32_t(gc.at("cmax_rows").as_int()),cols=uint32_t(gc.at("cmax_cols").as_int());
                if(!cmax||uint64_t(rows)*cols!=cmax_count||rows<2||cols<2){error="view: invalid C_max table";return false;}
                auto mx=floats(gc.at("m_to_xyz"),9),mr=floats(gc.at("m_to_rgb"),9),k=floats(gc.at("k"),22);
                auto cb=gpu->upload(cmax,size_t(cmax_count)*4,error);if(!cb)return false;
                uint32_t meta[]={count,rows,cols,gc.at("lightness_compression_active").as_bool()?1u:0u};
                next=allocate(gpu,w,h,error);if(!next.valid())return false;
                std::vector<Arg> args={Arg::buf(current.buf),Arg::inline_bytes(mx.data(),9),Arg::inline_bytes(mr.data(),9),Arg::buf(cb),Arg::inline_bytes(k.data(),22),Arg::inline_bytes(meta,4),Arg::buf(next.buf)};
                if(req.proof_long_edge)args.push_back(Arg::buf(stats));
                if(!gpu->dispatch(req.proof_long_edge?"spk_view_cam16":"spk_cam16ucs_compress",args,count,error)||!gpu->flush(error))return false;
                current=std::move(next);
            }
            encode_mode=uint32_t(transform.at("target_cctf_mode").as_int());
            if(encode_mode>3){error="view: unsupported target transfer function";return false;}
        }
    return true;
        };
        if(!req.cpu_output&&!convert(transform,req.export_intent))return false;
        result.file_width=w;result.file_height=h;
        uint32_t output_channels=req.output_channels,bits=req.rgba16?16u:8u;
        if(req.proof_long_edge){
            if(!req.export_intent||!transform.at("proof").is_object()){error="view: missing proof display transform";return false;}
            uint32_t qm[]={w*h,encode_mode,bits,0,1};
            if(!req.cpu_output&&(!gpu->dispatch("spk_view_pack",{Arg::buf(current.buf),Arg::inline_bytes(qm,5),Arg::buf(current.buf),Arg::buf(stats)},current.pixels(),error)||!gpu->flush(error)))return false;
            if(req.proof_long_edge<std::max(w,h)){
                double scale=double(req.proof_long_edge)/std::max(w,h);
                w=std::max(1u,uint32_t(std::lround(w*scale)));h=std::max(1u,uint32_t(std::lround(h*scale)));
                const float p[]={.5f,.5f,1,1,1,0,float(current.h)/current.w};
                if(!resample(gpu,current,w,h,p,0,0,error))return false;
            }
            if(!convert(transform.at("proof"),false))return false;
            uint32_t counts[3]{};
            if(req.cpu_output)std::copy(cpu_stats,cpu_stats+3,counts);
            else if(!gpu->read(stats.get(),0,counts,sizeof(counts),error))return false;
            result.moved_pixels=counts[0];result.clipped_pixels=counts[1];result.outside_pixels=counts[2];
            output_channels=4;bits=8;
        }
        const size_t bytes=size_t(w)*h*output_channels*(bits/8);
        // Vulkan storage writes and buffer copies operate on complete words.
        // RGB8/RGB16 can have a partial final word; only its live bytes escape.
        const size_t padded_bytes=(bytes+3)&~size_t(3);
        auto packed=gpu->alloc(padded_bytes,error);if(!packed)return false;
        uint32_t pm[]={w*h,encode_mode,bits,output_channels,0};
        const size_t jobs=output_channels==3?padded_bytes/4:size_t(w)*h;
        if(!gpu->dispatch("spk_view_pack",{Arg::buf(current.buf),Arg::inline_bytes(pm,5),Arg::buf(packed),Arg::buf(stats)},jobs,error)||!gpu->flush(error))return false;
        // Only the packed result is needed from here. Drop the final float
        // plane before allocating its CPU output; the pool may reuse it, while
        // device_output keeps ownership of packed without a readback.
        const size_t finished_float_bytes=current.bytes();
        current={};stats.reset();
        result.post_ms=ms(started);
        result.width=w;result.height=h;result.source_width=surface_w;result.source_height=surface_h;
        if(device_output){device_output->w=w;device_output->h=h;device_output->c=2;device_output->buf=std::move(packed);return true;}
        // A large CPU readback should not overlap the now-idle float planes.
        // Keep packed (and every other live/cache handle) while returning the
        // unused scratch. Small previews retain their normal warm pool.
        if(!gpu->trim_idle_for_phase(finished_float_bytes,0,error))return false;
        result.post_ms=ms(started);
        auto read=Clock::now();result.pixels.resize(padded_bytes);
        if(!gpu->read(packed.get(),0,result.pixels.data(),padded_bytes,error))return false;
        result.pixels.resize(bytes);
        result.readback_ms=ms(read);result.width=w;result.height=h;result.source_width=surface_w;result.source_height=surface_h;
        return true;
    }catch(const std::exception& e){error=e.what();return false;}
}

bool process_hybrid(gpu::Gpu* physical,gpu::Gpu* output,const Image& print,
                    const Request& request,const Json& transform,
                    const float* cmax,uint32_t cmax_count,Result& result,
                    std::string& error,const gpu::BufferRef& di_lut,
                    uint32_t di_lut_size,double grain_chroma_finish){
    if(!physical||!output||output->is_cpu()||!print.valid()){
        error="hybrid output requires a physical image and hardware GPU";return false;
    }
    const auto started=Clock::now();
    output->begin_frame();
    struct Finish {gpu::Gpu* gpu;~Finish(){gpu->end_frame();gpu->trim_pool(0);}} finish{output};
    try{
        physical->trim_pool(0);
        constexpr size_t chunk_bytes=8u<<20;
        std::vector<uint32_t> staging(std::min(chunk_bytes,print.bytes())/4);
        size_t transferred=0;
        auto transfer=[&](gpu::Buffer* src,size_t bytes,gpu::BufferRef& dst)->bool{
            dst=output->alloc(bytes,error);if(!dst)return false;
            for(size_t at=0;at<bytes;){
                if(request.cancelled&&request.cancelled()){error="GPU output transfer cancelled";return false;}
                const size_t count=std::min(bytes-at,staging.size()*4);
                if(!physical->read(src,at,staging.data(),count,error))return false;
                auto block=output->upload(staging.data(),count,error);if(!block)return false;
                if(!output->copy(dst.get(),at,block.get(),0,count,error))return false;
                transferred+=count;at+=count;
            }
            return true;
        };
        Image input;input.w=print.w;input.h=print.h;input.c=print.c;
        if(!transfer(print.buf.get(),print.bytes(),input.buf))return false;
        gpu::BufferRef lut;
        if(di_lut&&!transfer(di_lut.get(),physical->size_bytes(di_lut.get()),lut))return false;
        const double transfer_ms=ms(started);
        Request accelerated=request;accelerated.cpu_output=false;
        if(request.progress)request.progress(.72,"grade");
        if(!process(output,input,accelerated,transform,cmax,cmax_count,result,error,lut,di_lut_size,nullptr,grain_chroma_finish))return false;
        result.transfer_ms=transfer_ms;result.transfer_bytes=transferred;
        return true;
    }catch(const std::exception& e){error=std::string("GPU output: ")+e.what();return false;}
}
}
