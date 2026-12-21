#pragma once
#include "../src/pipeline/local_masks.hpp"
#include "../src/pipeline/view.hpp"
#include <cmath>

namespace spkhost {
// Scene exposure on canonical source coordinates. The upstream node applies
// the geometry mapping and the CAT16 gains before spectral reconstruction.
inline bool validate_scene_masks(const std::string& stamp,uint32_t w,uint32_t h,std::string& error) {
    if(stamp.empty())return true;
    spk::Json json;
    if(stamp.size()>1024*1024||!spk::Json::parse(stamp,json,error)){error="invalid scene mask recipe";return false;}
    try{spk::view::prepare_local_masks(json,w,h);return true;}catch(const std::exception& e){error=e.what();return false;}
}
inline bool install_scene_masks(spk_session* session,const std::string& stamp,uint32_t source_w,uint32_t source_h,std::string& error) {
    if(spk::view::scene_layers_match(session,stamp))return true;
    spk::Json json;
    if(stamp.empty())json=spk::Json::array();
    else if(stamp.size()>1024*1024||!spk::Json::parse(stamp,json,error)){error="invalid scene mask recipe";return false;}
    try {
        const auto masks=spk::view::prepare_local_masks(json,source_w,source_h);
        const double scale=std::min(1.0,4096.0/std::max(1u,std::max(source_w,source_h)));
        const uint32_t w=std::max(1u,uint32_t(std::lround(source_w*scale))),h=std::max(1u,uint32_t(std::lround(source_h*scale)));
        std::vector<std::vector<uint16_t>> planes(masks.count);
        std::vector<spk_scene_layer> layers(masks.count);
        for(uint32_t index=0;index<masks.count;index++){
            const float* p=masks.config.data()+32*index;auto& plane=planes[index];plane.resize(size_t(w)*h);
            auto raster=[&](int x,int y){const int rw=int(p[11]),rh=int(p[12]);return masks.rasters[size_t(p[10])+size_t(std::clamp(y,0,rh-1))*rw+std::clamp(x,0,rw-1)];};
            for(uint32_t y=0;y<h;y++)for(uint32_t x=0;x<w;x++){
                const double u=(x+.5)/w,v=(y+.5)/h;float c=0;
                if(p[0]==0){const double dx=p[7]-p[5],dy=p[8]-p[6],den=dx*dx+dy*dy;if(den>1e-8)c=1-spk::view::mask_smooth((1-p[4])*.5f,(1+p[4])*.5f,float(((u-p[5])*dx+(v-p[6])*dy)/den));}
                else if(p[0]==1){
                    const double dx=(u-p[5])/std::max(.005,double(std::abs(p[7]-p[5])));
                    const double dy=(v-p[6])/std::max(.005,double(std::abs(p[8]-p[6])));
                    c=1-spk::view::mask_smooth(std::max(0.f,1-p[4]),1,float(std::hypot(dx,dy)));
                }
                else {const double rx=u*p[11]-.5,ry=v*p[12]-.5,fx=rx-std::floor(rx),fy=ry-std::floor(ry);const int ix=int(std::floor(rx)),iy=int(std::floor(ry));c=float((1-fy)*((1-fx)*raster(ix,iy)+fx*raster(ix+1,iy))+fy*((1-fx)*raster(ix,iy+1)+fx*raster(ix+1,iy+1)));}
                if(p[3])c=1-c;plane[size_t(y)*w+x]=uint16_t(std::lround(std::clamp(c,0.f,1.f)*65535));
            }
            auto& layer=layers[index];layer.plane=plane.data();layer.width=w;layer.height=h;layer.coverage=p[1]!=0?p[2]:0;
            const double exposure=p[16]*std::log(2.),temperature=p[20]/100.,tint=p[21]/100.;
            layer.log_gain[0]=float(exposure+std::log(1+.18*temperature));
            layer.log_gain[1]=float(exposure+std::log(1-.12*tint));
            layer.log_gain[2]=float(exposure+std::log(1-.18*temperature));
        }
        const auto status=spk_set_scene_layers(session,layers.data(),uint32_t(layers.size()),nullptr,stamp.c_str(),nullptr);
        if(status!=SPK_OK){error=spk_last_error(nullptr);return false;}
        return true;
    }catch(const std::exception& e){error=e.what();return false;}
}
}
