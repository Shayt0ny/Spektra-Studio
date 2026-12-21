// Experimental density -> scan XYZ table. Kept before glare/gamut/spatial
// finishing so a speed shortcut cannot quietly move a photographic effect.
#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <vector>
namespace spk {
inline bool cpu_print_lut65_requested(){const char* value=std::getenv("SPEKTRAFILM_CPU_PRINT_LUT");return value&&std::strcmp(value,"65")==0;}
struct CpuPrintLut65 {
    static constexpr unsigned side=65;
    std::array<double,3> lo{},hi{};
    std::vector<float> table;
    bool contains(const std::array<double,3>& low,const std::array<double,3>& high)const{
        if(table.empty())return false;
        for(unsigned c=0;c<3;c++)if(low[c]<lo[c]||high[c]>hi[c])return false;
        return true;
    }
    bool lookup(const double* input,double* output)const{
        if(table.size()!=size_t(side)*side*side*3)return false;
        unsigned base[3];double weight[3][4];
        for(unsigned c=0;c<3;c++){
            const double p=(input[c]-lo[c])/(hi[c]-lo[c])*(side-1);
            if(!std::isfinite(p)||p<0||p>side-1+1e-12)return false;
            base[c]=unsigned(std::clamp(int(p)-1,0,int(side)-4));
            for(unsigned a=0;a<4;a++){
                weight[c][a]=1;
                for(unsigned b=0;b<4;b++)if(a!=b)weight[c][a]*=(p-base[c]-b)/(double(a)-b);
            }
        }
        std::fill_n(output,3,0.);
        for(unsigned a=0;a<4;a++)for(unsigned b=0;b<4;b++)for(unsigned c=0;c<4;c++){
            const double contribution=weight[0][a]*weight[1][b]*weight[2][c];
            const size_t at=((size_t(base[0]+a)*side+base[1]+b)*side+base[2]+c)*3;
            for(unsigned channel=0;channel<3;channel++)output[channel]+=contribution*table[at+channel];
        }
        for(unsigned c=0;c<3;c++)output[c]=output[c]*output[c]*output[c];
        return true;
    }
};
} // namespace spk
