#pragma once
#include "image.hpp"
#include "colour.hpp"
#include "json.hpp"
#include <array>
#include <cmath>
#include <stdexcept>

namespace spk::watermarks {
struct Mark {uint32_t w=0,h=0;std::vector<uint8_t> rgba;double x=.8,y=.9,size=.2,angle=0,opacity=1;bool enabled=true;std::string color;};
inline double number(const Json& j,const char* key,double lo,double hi){const auto& v=j.at(key);if(!v.is_number()||!std::isfinite(v.as_double())||v.as_double()<lo||v.as_double()>hi)throw std::runtime_error(std::string("watermark: invalid ")+key);return v.as_double();}
inline std::vector<uint8_t> base64(const std::string& text,size_t wanted){
    if(text.size()!=4*((wanted+2)/3))throw std::runtime_error("watermark: incorrect RGBA payload length");
    const std::string alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";std::vector<uint8_t> out;out.reserve(wanted);uint32_t bits=0;int n=0;bool padded=false;
    for(char c:text){if(c=='='){padded=true;continue;}const size_t value=alphabet.find(c);if(padded||value==std::string::npos)throw std::runtime_error("watermark: invalid base64");bits=(bits<<6)|uint32_t(value);n+=6;if(n>=8){n-=8;out.push_back(uint8_t(bits>>n));}}
    if(out.size()!=wanted)throw std::runtime_error("watermark: incorrect decoded size");return out;
}
inline std::vector<Mark> decode(const Json& value){
    if(value.is_null())return{};if(!value.is_array()||value.items().size()>4)throw std::runtime_error("watermark: at most four marks are allowed");
    std::vector<Mark> out;size_t total=0;
    for(const auto& item:value.items()){
        Mark m;const auto& asset=item.at("asset");const double width=number(asset,"width",1,1024),height=number(asset,"height",1,1024);if(std::floor(width)!=width||std::floor(height)!=height)throw std::runtime_error("watermark: dimensions must be integers");m.w=uint32_t(width);m.h=uint32_t(height);
        if((total+=size_t(m.w)*m.h)>1024*1024)throw std::runtime_error("watermark: total asset size exceeds the limit");
        if(!item.at("enabled").is_bool()||!asset.at("rgba").is_string())throw std::runtime_error("watermark: invalid asset");
        m.rgba=base64(asset.at("rgba").as_string(),size_t(m.w)*m.h*4);m.enabled=item.at("enabled").as_bool();
        m.x=number(item,"x",0,1);m.y=number(item,"y",0,1);m.size=number(item,"size",.005,2);m.angle=number(item,"angle",-180,180);m.opacity=number(item,"opacity",0,1);
        m.color=item.at("color").as_string();if(!m.color.empty()){if(m.color.size()!=7||m.color[0]!='#'||m.color.find_first_not_of("0123456789abcdefABCDEF",1)!=std::string::npos)throw std::runtime_error("watermark: invalid fill colour");}
        out.push_back(std::move(m));
    }return out;
}
inline bool apply(gpu::Gpu* gpu,Image& current,const Json& json,const Mat3& matrix,bool linear,std::string& error,
                  const std::array<double,9>& mapping={1,0,0,0,1,0,0,0,1},double source_aspect=0,uint32_t row0=0,uint32_t frame_h=0){
    try{const auto marks=decode(json);for(const auto& m:marks){if(!m.enabled||m.opacity==0)continue;
        std::vector<double> pixels(size_t(m.w)*m.h*4);double fill[3]{};
        for(int c=0;c<3;c++)if(!m.color.empty())fill[c]=double(std::stoi(m.color.substr(1+2*c,2),nullptr,16))/255.;
        for(size_t i=0;i<size_t(m.w)*m.h;i++){double rgb[3],working[3],alpha=m.rgba[4*i+3]/255.;
            for(int c=0;c<3;c++){double v=m.color.empty()?m.rgba[4*i+c]/255.:fill[c];rgb[c]=v<=.04045?v/12.92:std::pow((v+.055)/1.055,2.4);}
            matrix.apply(rgb,working);for(int c=0;c<3;c++)pixels[4*i+c]=working[c]*alpha;pixels[4*i+3]=alpha;
        }
        std::array<double,17> p{};std::copy(mapping.begin(),mapping.end(),p.begin());p[9]=m.x;p[10]=m.y;p[11]=m.size;
        p[12]=std::cos(m.angle*3.14159265358979323846/180);p[13]=std::sin(m.angle*3.14159265358979323846/180);p[14]=m.opacity;p[15]=source_aspect>0?source_aspect:double(current.w)/current.h;p[16]=linear?1:0;
        const uint32_t meta[]={uint32_t(current.pixels()),current.w,current.h,m.w,m.h,row0,frame_h?frame_h:current.h};
        auto logo=gpu->upload_f32(pixels.data(),pixels.size(),error),config=gpu->upload_f32(p.data(),p.size(),error);
        Image next;next.w=current.w;next.h=current.h;next.c=3;next.buf=gpu->alloc(next.bytes(),error);
        if(!logo||!config||!next.valid()||!gpu->dispatch("spk_watermark",{gpu::Arg::buf(current.buf),gpu::Arg::buf(logo),gpu::Arg::buf(config),gpu::Arg::inline_bytes(meta,7),gpu::Arg::buf(next.buf)},current.pixels(),error)||!gpu->flush(error))return false;
        current=std::move(next);
    }return true;}catch(const std::exception& e){error=e.what();return false;}
}
}
