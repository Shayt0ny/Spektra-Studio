// Native experiment: only negative density -> scan XYZ is sampled into 65^3.
// Glare, gamut compression, scanner blur/sharpening and output keep their
// original order. No production path or material profile is changed here.
#include "pipeline/pipeline.hpp"
#include "gpu/cpu64_workers.hpp"
#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <memory>
#include <random>
#include <stdexcept>

using namespace spk;
using Clock=std::chrono::steady_clock;
constexpr unsigned N=65,W=640,H=480;
double ms(Clock::time_point t){return std::chrono::duration<double,std::milli>(Clock::now()-t).count();}
void need(bool okay,const std::string& error){if(!okay)throw std::runtime_error(error);}
Image upload(gpu::Gpu& gpu,const std::vector<double>& values,unsigned w,unsigned h,std::string& error){
    Image image;image.w=w;image.h=h;
    image.buf=gpu.upload_persistent_f32(values.data(),values.size(),error);need(bool(image.buf),error);return image;
}
std::vector<double> read(gpu::Gpu& gpu,const Image& image,std::string& error){
    std::vector<double> values(image.elements());need(gpu.read_f64(image.buf.get(),values.size(),values.data(),error),error);return values;
}
void save(const std::filesystem::path& path,const std::vector<double>& values){
    std::ofstream file(path,std::ios::binary);file.write(reinterpret_cast<const char*>(values.data()),values.size()*sizeof(double));need(bool(file),"write experiment pixels");
}
int main(int argc,char** argv)try{
    need(argc==3||argc==4,"usage: spk_cpu_print_lut65 resources owned-output-directory [cubic]");
    const bool cubic=argc==4&&std::string(argv[3])=="cubic";
    const std::string resources=argv[1];const std::filesystem::path directory=argv[2];std::filesystem::create_directories(directory);
    std::string error;Blob blob;need(blob.open(resources+"/spektrafilm_constants.bin",error),error);
    Colour colour;need(colour.init(blob,error),error);SetupCache cache;
    std::unique_ptr<gpu::Gpu> cpu(gpu::Gpu::create_cpu64(error));need(bool(cpu),error);
    gpu::cpu64::Workers workers;
    std::ifstream filters_file(resources+"/neutral_print_filters.json");
    const std::string filters_text((std::istreambuf_iterator<char>(filters_file)),{});Json filters;
    need(Json::parse(filters_text,filters,error),error);
    struct Case{const char* name;const char* film;const char* paper;bool scan;double exposure;double filter;double glare;};
    const Case cases[]={
        {"portra","kodak_portra_400","kodak_portra_endura",false,1,0,1},
        {"portra_filters","kodak_portra_400","kodak_portra_endura",false,2,.4,1},
        {"portra_low","kodak_portra_400","kodak_portra_endura",false,.25,-.4,4},
        {"trix","kodak_tri_x_400","ilford_multigrade_iv_rc",false,1,0,1},
        {"provia","fujifilm_provia_100f","kodak_portra_endura",true,1,0,1},
    };
    Json rows=Json::array();
    for(const auto& item:cases){
        Params params;need(init_params(resources,item.film,item.paper,filters,params,error),error);
        params.settings.working_precision="float64";params.settings.grain_sampler="exact";
        params.camera.auto_exposure=false;params.io.scan_film=item.scan;
        params.io.output_color_space="sRGB";params.io.output_cctf_encoding=false;
        params.enlarger.print_exposure=item.exposure;params.enlarger.y_filter_shift=item.filter;
        params.enlarger.m_filter_shift=-item.filter;params.enlarger.filter_shift_scale=100;
        params.print_render.glare.amount=item.glare;
        // This table crosses paper development; enlarger defocus cannot be
        // moved to the end. A product path must fall back when it is active.
        need(params.enlarger.lens_blur==0,"enlarger blur requires exact path");
        Pipeline pipeline(cpu.get(),&colour,&blob,&cache);need(pipeline.build(params,error),error);
        pipeline.set_source_shape(W,H,W,H);pipeline.set_stochastic_seed(123456);
        cpu->begin_frame();
        auto warm=upload(*cpu,std::vector<double>{.5,.5,.5},1,1,error);Image warmed;
        need(pipeline.run_print(warm,warmed,nullptr,error),error);warm={};warmed={};
        std::array<double,3> lo{},hi{};
        for(unsigned c=0;c<3;c++)hi[c]=params.film.density_max[c]+params.film_render.grain.density_min[c]+.05;
        std::vector<double> grid(size_t(N)*N*N*3);
        for(unsigned a=0;a<N;a++)for(unsigned b=0;b<N;b++)for(unsigned c=0;c<N;c++){
            const unsigned index[3]={a,b,c};const size_t at=((size_t(a)*N+b)*N+c)*3;
            for(unsigned channel=0;channel<3;channel++)grid[at+channel]=lo[channel]+(hi[channel]-lo[channel])*index[channel]/(N-1);
        }
        auto start=Clock::now();Pipeline::Chain grid_in,grid_out;grid_in.cur=upload(*cpu,grid,N,N*N,error);
        need(pipeline.print_spectral(std::move(grid_in),grid_out,error),error);
        auto xyz=read(*cpu,grid_out.cur,error);std::vector<float> table(xyz.size());
        for(size_t i=0;i<xyz.size();i++)table[i]=float(std::cbrt(xyz[i]));
        const double bake_ms=ms(start);grid_out={};grid.clear();xyz.clear();
        // Smooth gradients and dense random saturated dye combinations. The
        // bottom strips explicitly probe equal-density ramps and cube faces.
        std::vector<double> input(size_t(W)*H*3);std::mt19937 rng(19);
        for(unsigned y=0;y<H;y++)for(unsigned x=0;x<W;x++)for(unsigned c=0;c<3;c++){
            double t=double(rng())/double(rng.max());
            if(y<H/2)t=c==0?double(x)/(W-1):c==1?double(y)/(H/2-1):.3+.2*std::sin(x*.03);
            if(y>=H-16)t=double(x)/(W-1);
            if(y==H-1)t=(x>>(c+1))&1;
            input[(size_t(y)*W+x)*3+c]=lo[c]+t*(hi[c]-lo[c]);
        }
        auto negative=upload(*cpu,input,W,H,error);Image exact;
        start=Clock::now();need(pipeline.run_print(negative,exact,nullptr,error),error);need(cpu->flush(error),error);
        const double exact_ms=ms(start);auto exact_values=read(*cpu,exact,error);exact={};
        start=Clock::now();std::vector<double> approximate(input.size());
        workers.run(input.size()/3,[&](size_t first,size_t last){for(size_t i=first;i<last;i++){
            unsigned base[3];double weight[3][4]{};
            for(unsigned c=0;c<3;c++){
                const double p=(input[3*i+c]-lo[c])/(hi[c]-lo[c])*(N-1);
                // Out-of-domain inputs must reject/rebake, never silently clip.
                if(!std::isfinite(p)||p<0||p>double(N-1)+1e-12)throw std::runtime_error("density outside LUT domain");
                if(cubic){
                    base[c]=unsigned(std::clamp(int(p)-1,0,int(N)-4));
                    for(unsigned a=0;a<4;a++){
                        weight[c][a]=1;
                        for(unsigned b=0;b<4;b++)if(a!=b)weight[c][a]*=(p-base[c]-b)/(double(a)-b);
                    }
                }else{
                    base[c]=std::min(unsigned(p),N-2);const double fraction=p-base[c];weight[c][0]=1-fraction;weight[c][1]=fraction;
                }
            }
            const unsigned taps=cubic?4:2;
            for(unsigned a=0;a<taps;a++)for(unsigned b=0;b<taps;b++)for(unsigned c=0;c<taps;c++){
                const double contribution=weight[0][a]*weight[1][b]*weight[2][c];
                const size_t at=((size_t(base[0]+a)*N+base[1]+b)*N+base[2]+c)*3;
                for(unsigned channel=0;channel<3;channel++)approximate[3*i+channel]+=contribution*table[at+channel];
            }
            for(unsigned c=0;c<3;c++){double& v=approximate[3*i+c];v=v*v*v;}
        }},24);
        const double lookup_ms=ms(start);
        Pipeline::Chain current;current.cur=upload(*cpu,approximate,W,H,error);
        start=Clock::now();
        using Stage=bool(Pipeline::*)(Pipeline::Chain,Pipeline::Chain&,std::string&);
        for(Stage stage:{&Pipeline::print_glare,&Pipeline::print_linear,&Pipeline::print_scan_finish,&Pipeline::print_output}){
            Pipeline::Chain next;need((pipeline.*stage)(std::move(current),next,error),error);current=std::move(next);
        }
        need(cpu->flush(error),error);const double remainder_ms=ms(start);
        save(directory/(std::string(item.name)+"-exact.f64"),exact_values);
        save(directory/(std::string(item.name)+"-lut.f64"),read(*cpu,current.cur,error));
        Json row=Json::object();row.set("case",Json(std::string(item.name)));row.set("bake_ms",Json(bake_ms));
        row.set("exact_print_ms",Json(exact_ms));row.set("lookup_ms",Json(lookup_ms));row.set("remainder_ms",Json(remainder_ms));
        row.set("grid",Json(double(N)));row.set("interpolation",Json(std::string(cubic?"local-cubic":"trilinear")));row.set("table_bytes",Json(double(table.size()*sizeof(float))));rows.push(row);
        std::cout<<row.dump()<<std::endl;current={};negative={};cpu->end_frame();
    }
    Json report=Json::object();report.set("production_enabled",Json(false));report.set("width",Json(double(W)));report.set("height",Json(double(H)));report.set("rows",rows);
    std::ofstream(directory/"native-report.json")<<report.dump();return 0;
}catch(const std::exception& error){std::cerr<<error.what()<<std::endl;return 1;}
