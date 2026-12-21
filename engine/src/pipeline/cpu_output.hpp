#pragma once
// CPU output-colour conversion. Its input stays double on the native CPU
// executor; hardware previews retain their float32/readback contract.
#include "core/cam16.hpp"
#include "core/colour.hpp"
#include "core/json.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <stdexcept>

namespace spk::view {
class CpuOutput {
    Colour colour_;
    Cam16Setup cam_;
    std::array<double,9> matrix_{},to_xyz_{},to_rgb_{};
    std::array<double,22> k_{};
    std::string source_,target_;
    const float* cmax_=nullptr;
    uint32_t rows_=0,cols_=0;
    bool convert_=false,compress_=false,lightness_=false;
    static void matrix(const std::array<double,9>& m,const double* c,double* out){
        for(size_t i=0;i<3;i++)out[i]=m[3*i]*c[0]+m[3*i+1]*c[1]+m[3*i+2]*c[2];
    }
    template<size_t N> static void numbers(const Json& value,std::array<double,N>& out){
        if(!value.is_array()||value.items().size()!=N)throw std::runtime_error("CPU output: invalid transform constants");
        for(size_t i=0;i<N;i++){out[i]=value.items()[i].as_double();if(!value.items()[i].is_number()||!std::isfinite(out[i]))throw std::runtime_error("CPU output: nonfinite constant");}
    }
public:
    struct Stats { bool moved=false,outside=false,clipped=false; };
    CpuOutput(const Json& transform,const float* cmax,uint32_t count,bool compress){
        source_=transform.at("source_color_space").as_string();target_=transform.at("target_color_space").as_string();
        const auto& gc=transform.at("gamut_compress");
        compress_=compress&&gc.at("algorithm").as_string()=="cam16ucs";
        convert_=source_!=target_||compress_;
        if(!convert_)return;
        if(!colour_.known_cctf(source_)||!colour_.known_cctf(target_))throw std::runtime_error("CPU output: unsupported transfer function");
        numbers(transform.at("matrix"),matrix_);
        if(!compress_)return;
        numbers(gc.at("m_to_xyz"),to_xyz_);numbers(gc.at("m_to_rgb"),to_rgb_);numbers(gc.at("k"),k_);
        rows_=uint32_t(gc.at("cmax_rows").as_int());cols_=uint32_t(gc.at("cmax_cols").as_int());
        if(rows_<2||cols_<2||!cmax||uint64_t(rows_)*cols_!=count)throw std::runtime_error("CPU output: invalid C_max table");
        cmax_=cmax;lightness_=gc.at("lightness_compression_active").as_bool();
        cam_.F_L=k_[0];cam_.N_bb=k_[1];cam_.N_cb=k_[2];cam_.n=k_[3];cam_.z=k_[4];cam_.A_w=k_[5];cam_.c=k_[6];cam_.N_c=k_[7];
        for(size_t c=0;c<3;c++)cam_.D_rgb[c]=k_[19+c];
        if(k_[9]<=k_[8]||k_[11]<=0||k_[13]<=k_[12]||k_[14]<=0)throw std::runtime_error("CPU output: invalid gamut limits");
    }
    template<class T> Stats pixel(const T* input,double* output)const{
        Stats stats;double c[3]={input[0],input[1],input[2]};
        if(convert_){
            for(double& v:c)v=colour_.cctf_decode(v,source_);
            double converted[3];matrix(matrix_,c,converted);std::copy(converted,converted+3,c);
            if(compress_){
                double xyz[3],jab[3];matrix(to_xyz_,c,xyz);xyz_to_cam16ucs(cam_,xyz,jab);
                double h=std::atan2(jab[2],jab[1]),chroma=std::hypot(jab[1],jab[2]);
                if(lightness_)jab[0]=reinhard_knee(jab[0]/k_[18],k_[15],k_[16],k_[17])*k_[18];
                const double li=(std::clamp(jab[0],k_[8],k_[9])-k_[8])/(k_[9]-k_[8])*(rows_-1);
                const int l0=std::clamp(int(std::floor(li)),0,int(rows_)-2);const double lf=li-l0;
                const double hi=(h-k_[10])/k_[11],hf=hi-std::floor(hi);const int h0=((int(std::floor(hi))%int(cols_))+int(cols_))%int(cols_),h1=(h0+1)%cols_;
                const auto sample=[&](int l,int hue){return double(cmax_[size_t(l)*cols_+hue]);};
                const double maximum=(1-lf)*((1-hf)*sample(l0,h0)+hf*sample(l0,h1))+lf*((1-hf)*sample(l0+1,h0)+hf*sample(l0+1,h1));
                const double safe=std::max(maximum,1e-9),distance=chroma/safe;
                stats.moved=distance>k_[12];stats.outside=distance>1;
                const double mapped=reinhard_knee(distance,k_[12],k_[13],k_[14])*safe;
                jab[1]=mapped*std::cos(h);jab[2]=mapped*std::sin(h);
                cam16ucs_to_xyz(cam_,jab,xyz);matrix(to_rgb_,xyz,c);
            }
            for(double& v:c)v=colour_.cctf_encode(v,target_);
        }
        for(size_t i=0;i<3;i++){output[i]=c[i];stats.clipped|=c[i]<=0||c[i]>=1;}
        return stats;
    }
    static uint16_t code16(double value){return std::isnan(value)?0:uint16_t(std::floor(std::clamp(value,0.,1.)*65535+.5));}
    static uint8_t code8(uint16_t value){return uint8_t((uint32_t(value)*255+32767)/65535);}
};
}
