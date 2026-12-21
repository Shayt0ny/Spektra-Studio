// Instant-card geometry and authored ink. Image formation remains in the
// existing material pipeline; this is an output object, after photo grading.
#pragma once
#include "view.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <stdexcept>

namespace spk::view {
struct InstantPaper {
    bool active=false,allow_image=false;
    double width=0,height=0,x=0,y=0,image_w=0,image_h=0,ppm=1;
    double center_x=.5,center_y=.5,zoom=1;
    unsigned turns=0;bool flip_h=false,polaroid=false;
    bool border=true,mtf=false;unsigned resolution=0;
    uint32_t w=0,h=0,ink_w=1,ink_h=1;
    double ink_x=0,ink_y=0,ink_width=1,ink_height=1;
    std::vector<float> ink{0,0,0,0}; // premultiplied linear ProPhoto + coverage
};
inline double ink_number(const Json& value,double lo,double hi){
    if(!value.is_number()||!std::isfinite(value.as_double())||value.as_double()<lo||value.as_double()>hi)
        throw std::runtime_error("view: invalid instant ink coordinate/width");
    return value.as_double();
}
inline double ink_noise(double x,double y){
    auto hash=[](int x,int y){uint32_t z=uint32_t(x)*374761393u+uint32_t(y)*668265263u;z=(z^(z>>13))*1274126177u;return double(z^(z>>16))/4294967295.;};
    const int xx=int(std::floor(x)),yy=int(std::floor(y));double fx=x-xx,fy=y-yy;fx=fx*fx*(3-2*fx);fy=fy*fy*(3-2*fy);
    return (1-fy)*((1-fx)*hash(xx,yy)+fx*hash(xx+1,yy))+fy*((1-fx)*hash(xx,yy+1)+fx*hash(xx+1,yy+1));
}
struct InkStroke {std::string color,tip;double width;std::vector<std::array<double,3>> points;};
inline InstantPaper prepare_instant_paper(const std::string& stock,const Json& notes,uint32_t photo_w,uint32_t photo_h,const std::array<float,9>& palette,const Json& framing=Json(),const Json& presentation=Json()){
    InstantPaper out;std::string key;
    // 54x86 / 46x62 mm published sizes. Approximate 7 mm top follows the
    // official front-on illustration; it is not a factory tolerance claim.
    if(stock=="research_instax_mini") {out.width=54;out.height=86;out.x=4;out.y=7;out.image_w=46;out.image_h=62;key="mini";}
    else if(stock=="research_polaroid_600_legacy") {out.width=88.9;out.height=107.95;out.image_w=out.image_h=79.375;out.x=out.y=(out.width-out.image_w)/2;out.polaroid=true;key="polaroid600";}
    else return out;
    if(!presentation.is_null()){
        if(!presentation.is_object())throw std::runtime_error("view: instant output must be an object");
        const auto& value=presentation.at(key);
        if(!value.is_null()){
            if(!value.is_object())throw std::runtime_error("view: invalid instant output");
            for(auto name:{"border","mtf"})if(!value.at(name).is_null()&&!value.at(name).is_bool())throw std::runtime_error("view: invalid instant output boolean");
            out.border=value.at("border").as_bool(true);out.mtf=value.at("mtf").as_bool(false);
            if(out.mtf&&!out.polaroid)throw std::runtime_error("view: MTF reference is only available for historical T-600");
            const auto& resolution=value.at("resolution");
            if(!resolution.is_null()){
                const double r=ink_number(resolution,0,4096);
                if(r!=std::floor(r)||(r!=0&&r<256))throw std::runtime_error("view: instant resolution must be 0 or an integer 256..4096");
                out.resolution=unsigned(r);
            }
        }
    }
    if(!framing.is_null()){
        if(!framing.is_object())throw std::runtime_error("view: instant framing must be an object");
        const auto& f=framing.at(key);
        if(!f.is_null()){
            if(!f.is_object())throw std::runtime_error("view: invalid instant framing");
            auto number=[&](const char* field,double fallback,double lo,double hi){return f.at(field).is_null()?fallback:ink_number(f.at(field),lo,hi);};
            out.center_x=number("x",.5,0,1);out.center_y=number("y",.5,0,1);out.zoom=number("zoom",1,1,8);
            const double turns=number("turns",0,0,3);if(turns!=std::floor(turns))throw std::runtime_error("view: instant turns must be an integer");out.turns=unsigned(turns);
            if(!f.at("flipH").is_null()&&!f.at("flipH").is_bool())throw std::runtime_error("view: instant flip must be a boolean");out.flip_h=f.at("flipH").as_bool();
        }
    }
    const double rw=out.turns%2?photo_h:photo_w,rh=out.turns%2?photo_w:photo_h;
    const double picture_scale=std::max(out.image_w/rw,out.image_h/rh)*out.zoom;
    const double ex=std::min(.5,out.image_w/(2*rw*picture_scale)),ey=std::min(.5,out.image_h/(2*rh*picture_scale));
    out.center_x=std::clamp(out.center_x,ex,1-ex);out.center_y=std::clamp(out.center_y,ey,1-ey);
    out.active=true;out.ppm=std::min(rw/out.image_w,rh/out.image_h);
    out.w=std::max(1u,uint32_t(std::lround((out.border?out.width:out.image_w)*out.ppm)));out.h=std::max(1u,uint32_t(std::lround((out.border?out.height:out.image_h)*out.ppm)));
    if(uint64_t(out.w)*out.h>uint64_t(UINT32_MAX)||out.w>65536||out.h>65536)throw std::runtime_error("view: instant paper is too large");
    if(notes.is_null())return out;
    if(!notes.is_object())throw std::runtime_error("view: instant notes must be an object");
    const auto& layer=notes.at(key);if(layer.is_null())return out;
    if(!layer.is_object())throw std::runtime_error("view: invalid instant note layer");
    if(!layer.at("allowImage").is_null()&&!layer.at("allowImage").is_bool())throw std::runtime_error("view: invalid instant ink scope");
    out.allow_image=layer.at("allowImage").as_bool(false);
    const auto& rows=layer.at("strokes");if(rows.is_null())return out;
    if(!rows.is_array()||rows.items().size()>128)throw std::runtime_error("view: at most 128 ink strokes");
    std::vector<InkStroke> strokes;size_t count=0;double travel=0,left=out.width,top=out.height,right=0,bottom=0;
    for(const auto& row:rows.items()){
        if(!row.is_object())throw std::runtime_error("view: invalid ink stroke");
        InkStroke s;s.color=row.at("color").as_string();s.tip=row.at("tip").as_string();s.width=ink_number(row.at("width"),.2,3);
        if(s.color!="gold"&&s.color!="silver"&&s.color!="black")throw std::runtime_error("view: unsupported ink colour");
        if(s.tip!="fine"&&s.tip!="paint"&&s.tip!="chisel")throw std::runtime_error("view: unsupported pen tip");
        const auto& points=row.at("points");if(!points.is_array()||points.items().empty()||points.items().size()>2048)throw std::runtime_error("view: invalid ink stroke points");
        for(const auto& point:points.items()){
            if(!point.is_array()||point.items().size()!=3)throw std::runtime_error("view: ink point needs x,y,pressure");
            std::array<double,3> p={ink_number(point.items()[0],0,out.width),ink_number(point.items()[1],0,out.height),ink_number(point.items()[2],.1,1)};
            if(!s.points.empty())travel+=std::hypot(p[0]-s.points.back()[0],p[1]-s.points.back()[1]);
            left=std::min(left,p[0]-s.width);right=std::max(right,p[0]+s.width);top=std::min(top,p[1]-s.width);bottom=std::max(bottom,p[1]+s.width);
            s.points.push_back(p);if(++count>8192||travel>5000)throw std::runtime_error("view: instant handwriting is too complex");
        }
        strokes.push_back(std::move(s));
    }
    if(strokes.empty())return out;
    left=std::max(0.,left);top=std::max(0.,top);right=std::min(out.width,right);bottom=std::min(out.height,bottom);
    const double scale=std::min({out.ppm,32.,2048./std::max(right-left,bottom-top)});
    out.ink_x=left;out.ink_y=top;out.ink_width=right-left;out.ink_height=bottom-top;
    out.ink_w=std::max(1u,uint32_t(std::ceil(out.ink_width*scale)));out.ink_h=std::max(1u,uint32_t(std::ceil(out.ink_height*scale)));
    out.ink.assign(size_t(out.ink_w)*out.ink_h*4,0);
    const double px=out.ink_width/out.ink_w,py=out.ink_height/out.ink_h,aa=std::max(px,py)*.7;
    size_t seed=0;
    for(const auto& s:strokes){
        // Each stroke accumulates coverage by max, so joins do not pool merely
        // because the input device delivered more points. Different strokes
        // composite in source order, like separate passes of a real pen.
        double sx0=out.width,sy0=out.height,sx1=0,sy1=0;
        for(const auto& p:s.points){sx0=std::min(sx0,p[0]-s.width);sy0=std::min(sy0,p[1]-s.width);sx1=std::max(sx1,p[0]+s.width);sy1=std::max(sy1,p[1]+s.width);}
        int x0=std::clamp(int(std::floor((sx0-left)/px)),0,int(out.ink_w)-1),y0=std::clamp(int(std::floor((sy0-top)/py)),0,int(out.ink_h)-1);
        int x1=std::clamp(int(std::ceil((sx1-left)/px)),x0+1,int(out.ink_w)),y1=std::clamp(int(std::ceil((sy1-top)/py)),y0+1,int(out.ink_h));
        const int sw=x1-x0,sh=y1-y0;std::vector<float> coverage(size_t(sw)*sh,0);
        auto segment=[&](const std::array<double,3>& a,const std::array<double,3>& b){
            auto metric=[&](double x,double y){return s.tip=="chisel"?std::array<double,2>{(x+y)*.70710678118,(y-x)*2.0203050891}:std::array<double,2>{x,y};};
            const auto ab=metric(b[0]-a[0],b[1]-a[1]);const double n=ab[0]*ab[0]+ab[1]*ab[1];
            int xx0=std::max(x0,int(std::floor((std::min(a[0],b[0])-s.width-left)/px))),xx1=std::min(x1,int(std::ceil((std::max(a[0],b[0])+s.width-left)/px)));
            int yy0=std::max(y0,int(std::floor((std::min(a[1],b[1])-s.width-top)/py))),yy1=std::min(y1,int(std::ceil((std::max(a[1],b[1])+s.width-top)/py)));
            for(int y=yy0;y<yy1;++y)for(int x=xx0;x<xx1;++x){
                const double mx=left+(x+.5)*px,my=top+(y+.5)*py;const auto q=metric(mx-a[0],my-a[1]);
                const double t=n>1e-12?std::clamp((q[0]*ab[0]+q[1]*ab[1])/n,0.,1.):0.;
                double radius=.5*s.width*(.55+.45*(a[2]+t*(b[2]-a[2])));
                radius*=1+.035*(ink_noise(mx*3+seed,my*3)-.5);
                const double distance=std::hypot(q[0]-t*ab[0],q[1]-t*ab[1]);
                const float alpha=float(std::clamp((radius+aa-distance)/(2*aa),0.,1.));
                auto& dst=coverage[size_t(y-y0)*sw+x-x0];dst=std::max(dst,alpha);
            }
        };
        for(size_t i=0;i<s.points.size();++i){
            const auto& a=s.points[i?i-1:0];const auto& b=s.points[i];
            const unsigned pieces=std::max(1u,unsigned(std::ceil(std::hypot(a[0]-b[0],a[1]-b[1])/std::max(.25,s.width*.75))));
            auto previous=a;
            for(unsigned j=1;j<=pieces;++j){const double t=double(j)/pieces;std::array<double,3> p;for(int k=0;k<3;++k)p[k]=a[k]+(b[k]-a[k])*t;segment(previous,p);previous=p;}
        }
        const size_t color=s.color=="gold"?0:s.color=="silver"?1:2;const bool metal=color<2;
        for(int y=y0;y<y1;++y)for(int x=x0;x<x1;++x){
            double alpha=coverage[size_t(y-y0)*sw+x-x0];if(alpha<=0)continue;
            const double mx=left+(x+.5)*px,my=top+(y+.5)*py;
            const double pigment=ink_noise(mx*8+seed,my*8),grain=ink_noise(mx*27,my*27+seed);
            alpha*=s.tip=="fine"?.91+.06*pigment:.97+.03*pigment;
            const double band=std::min(1.,scale/54.);const double shine=metal?(.06+.14*ink_noise(mx*1.3,my*1.3)+.10*band*std::pow(grain,8)):0;
            const double diffuse=metal?.72+.24*pigment: .86+.14*pigment;
            const size_t at=(size_t(y)*out.ink_w+x)*4;
            for(int c=0;c<3;++c){const double value=std::clamp(double(palette[color*3+c])*diffuse+shine,0.,1.);out.ink[at+c]=float(value*alpha+out.ink[at+c]*(1-alpha));}
            out.ink[at+3]=float(alpha+out.ink[at+3]*(1-alpha));
        }
        ++seed;
    }
    return out;
}
}
