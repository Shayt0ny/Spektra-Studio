// Experimental physical-coordinate grain. Inspired by Fotufilm's Film model
// (see WINDOWS_FILM_GRAIN_EXPERIMENT.md), independently implemented here.
// These are modelling assumptions, not new measurements of any stock.
#pragma once
#include "params.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <memory>
#include <mutex>
#include <vector>

namespace spk::film_grain {
constexpr int side = 256, levels = 17, stride = side + 1;
constexpr int plane = stride * stride;
constexpr float block = 128, fade = 16;
inline uint32_t hash(uint32_t v) {
    v ^= v >> 16; v *= 0x7feb352du; v ^= v >> 15; v *= 0x846ca68bu; return v ^ (v >> 16);
}
inline float unit(uint32_t v) { return float(hash(v) >> 8) / 16777216.f; }
struct Bank {
    bool silver = false;
    std::vector<float> sums;
    std::array<float, 3> dmax{}, gain{};
};
inline float integral(const Bank& b, int record, int level, float x, float y) {
    // Periodic integral of a zero-mean field. Supports footprints larger than
    // the tile, including low-resolution previews, without clamping their area.
    const float nx = std::floor(x / side), ny = std::floor(y / side);
    x -= nx * side; y -= ny * side;
    const int ix = int(x), iy = int(y);
    const float ax = x - ix, ay = y - iy;
    const float* p = b.sums.data() + (record * levels + level) * plane;
    const auto at = [&](int xx, int yy) { return p[yy * stride + xx]; };
    const float value = std::lerp(std::lerp(at(ix, iy), at(ix+1, iy), ax),
                                  std::lerp(at(ix, iy+1), at(ix+1, iy+1), ax), ay);
    return value + nx * std::lerp(at(side, iy), at(side, iy+1), ay)
                 + ny * std::lerp(at(ix, side), at(ix+1, side), ax)
                 + nx * ny * at(side, side);
}
inline float box(const Bank& b, int ch, int level, float x, float y, float pitch) {
    const float r = pitch * .5f;
    return (integral(b,ch,level,x+r,y+r) - integral(b,ch,level,x-r,y+r)
          - integral(b,ch,level,x+r,y-r) + integral(b,ch,level,x-r,y-r)) / (pitch*pitch);
}
inline float light(const Bank& b, int ch, int level, float x, float y, float pitch, uint32_t seed) {
    float result = 0;
    // Two independently placed coatings conceal repeated patches. Smooth
    // transitions avoid cutting clouds at block edges; squared weights keep
    // noise energy through the transition instead of fading the grain away.
    for (uint32_t lay = 0; lay < 2; ++lay) {
        const float wx = x + lay * block * .5f, wy = y + lay * block * .5f;
        const auto blend = [](float f) { float t = std::clamp((f-(block-fade))/(2*fade),0.f,1.f); return t*t*(3-2*t); };
        // Shift the grid so each transition straddles an actual block boundary.
        const int gx = int(std::floor((wx-fade)/block)), gy = int(std::floor((wy-fade)/block));
        const float tx = blend(wx - gx*block), ty = blend(wy - gy*block);
        float value = 0, energy = 0;
        for (int dy=0;dy<2;++dy) for (int dx=0;dx<2;++dx) {
            const float w = (dx?tx:1-tx)*(dy?ty:1-ty);
            if (w == 0) continue;
            const uint32_t h = hash(uint32_t(gx+dx)*0x9e3779b9u ^ uint32_t(gy+dy)*0x85ebca6bu
                                   ^ seed ^ uint32_t(b.silver?0:ch)*0xc2b2ae35u ^ lay*0x27d4eb2du);
            float xx=x, yy=y;
            if (h&1u) std::swap(xx,yy);
            if (h&2u) xx=-xx;
            if (h&4u) yy=-yy;
            xx += float((h>>3)&255u); yy += float((h>>11)&255u);
            value += w*box(b,ch,level,xx,yy,pitch); energy += w*w;
        }
        result += value/std::sqrt(energy);
    }
    return result * .7071067811865475f;
}
inline float density(const Bank& b, int ch, int level, float x, float y, float pitch, uint32_t seed) {
    return -std::log10(std::max(1.f+light(b,ch,level,x,y,pitch,seed),1e-5f));
}
inline std::shared_ptr<const Bank> build(const GrainParams& g, const double* dmax, bool silver) {
    auto b = std::make_shared<Bank>();
    b->silver = silver;
    b->sums.resize(3*levels*plane);
    struct Crystal { float x,y,draw,speed,radius,mark; };
    for(int ch=0;ch<3;++ch) {
        b->dmax[ch] = float(std::max(.01,dmax[ch]+g.density_min[ch]));
        std::vector<Crystal> crystals;
        constexpr int count=16384;
        for(uint32_t i=0;i<count;++i) {
            const uint32_t h=hash(i ^ uint32_t(silver?0:ch)*0x9e3779b9u ^ 0x671ab43du);
            const int cls=int(h%3u);
            const float scales[3]={.65f,1.f,1.6f}, speeds[3]={.45f,1.f,2.2f};
            // Mark dispersion and a size ladder give clouds different shapes
            // and strengths. Silver has a flatter, more opaque centre.
            crystals.push_back({side*unit(h+1),side*unit(h+2),unit(h+3),speeds[cls],
                (silver?.65f:1.45f)*scales[cls], .3f+.9f*unit(h+4)});
        }
        for(int level=0;level<levels;++level) {
            // Keep levels away from exactly zero/full development so the
            // emulsion base and saturated shoulder retain finite fluctuations.
            const float p=.015f+.97f*float(level)/(levels-1);
            std::vector<double> demand(side*side,0);
            for(const auto& c:crystals) {
                if(c.draw>=1-std::pow(1-p,c.speed)) continue;
                const int r=int(std::ceil((silver?3.f:5.f)*c.radius));
                for(int yy=int(c.y)-r;yy<=int(c.y)+r;++yy)
                    for(int xx=int(c.x)-r;xx<=int(c.x)+r;++xx) {
                        const float dx=xx+.5f-c.x,dy=yy+.5f-c.y;
                        const float rho2=(dx*dx+dy*dy)/(c.radius*c.radius);
                        const float cloud=silver?std::exp(-.5f*rho2):std::exp(-std::sqrt(rho2));
                        demand[((yy+side*2)%side)*side+(xx+side*2)%side]+=c.mark*cloud;
                    }
            }
            std::vector<double> trans(side*side);
            double mean=0;
            for(int i=0;i<side*side;++i) {
                const double d=silver?2.*(1-std::exp(-6*demand[i])):1.3*(1-std::exp(-demand[i]/1.3));
                trans[i]=std::pow(10.,-d); mean+=trans[i];
            }
            mean/=side*side;
            float* dst=b->sums.data()+(ch*levels+level)*plane;
            // Centring the summed-area table limits cancellation error for
            // tiny footprints. Accumulate in double, store only the bank in f32.
            std::vector<double> prev(stride,0),next(stride,0);
            for(int y=0;y<side;++y) {
                double row=0;
                for(int x=0;x<side;++x) {
                    row+=trans[y*side+x]/mean-1;
                    next[x+1]=prev[x+1]+row;
                    dst[(y+1)*stride+x+1]=float(next[x+1]);
                }
                std::swap(prev,next);
            }
        }
        // Match the existing model's analytic unblurred granularity at a
        // 48 µm square, middle density. This is an engineering anchor, NOT a
        // datasheet measurement nor a claim of Fotufilm's σ48 calibration.
        double sum=0,sum2=0;
        constexpr int n=4096;
        for(int i=0;i<n;++i) {
            const float v=density(*b,ch,8,4096*unit(i*2u),4096*unit(i*2u+1),48,19);
            sum+=v; sum2+=v*v;
        }
        const double sigma=std::sqrt(std::max(1e-12,sum2/n-(sum/n)*(sum/n)));
        const int grain_record=silver?1:ch;
        const double area=g.particle_area_um2*g.particle_scale[grain_record];
        const double target=b->dmax[ch]*std::sqrt(.5*(1-.5*g.uniformity[grain_record])*area/(48*48));
        b->gain[ch]=float(target/sigma);
    }
    return b;
}
inline std::shared_ptr<const Bank> cached_bank(const GrainParams& g,const double* dmax,bool silver) {
    // One bounded host cache, independent of amount, pitch and frame seed.
    // Each Pipeline uploads its own binding, so eviction cannot invalidate it.
    static std::mutex mutex;
    static std::vector<double> key;
    static std::shared_ptr<const Bank> cached;
    const std::vector<double> wanted={double(silver),dmax[0],dmax[1],dmax[2],g.density_min[0],g.density_min[1],
        g.density_min[2],g.particle_area_um2,g.particle_scale[0],g.particle_scale[1],g.particle_scale[2],
        g.uniformity[0],g.uniformity[1],g.uniformity[2]};
    std::lock_guard<std::mutex> lock(mutex);
    if(!cached||key!=wanted) {cached=build(g,dmax,silver);key=wanted;}
    return cached;
}
// Configuration: pitch, then per record dmax/gain, then each level's mean
// density fluctuation, std and next-level correlation at this footprint.
inline std::vector<float> configuration(const Bank& b,float pitch,float diffusion=0) {
    std::vector<float> cfg(3+3*(2+levels*3),0);
    cfg[0]=pitch;
    const float footprint=pitch*std::sqrt(1+12*diffusion*diffusion);
    cfg[160]=footprint;cfg[161]=b.silver?1.f:0.f;
    constexpr int n=2048;
    for(int ch=0;ch<3;++ch) {
        const int base=1+ch*(2+levels*3);
        cfg[base]=b.dmax[ch]; cfg[base+1]=b.gain[ch];
        std::vector<float> samples(n*levels);
        for(int l=0;l<levels;++l) {
            double sum=0,sum2=0;
            for(int i=0;i<n;++i) {
                const float v=density(b,ch,l,4096*unit(i*2u+91),4096*unit(i*2u+92),footprint,73);
                samples[l*n+i]=v;sum+=v;sum2+=v*v;
            }
            cfg[base+2+l*3]=float(sum/n);
            cfg[base+3+l*3]=float(std::sqrt(std::max(0.,sum2/n-(sum/n)*(sum/n))));
        }
        for(int l=0;l+1<levels;++l) {
            double cov=0;
            for(int i=0;i<n;++i)cov+=(samples[l*n+i]-cfg[base+2+l*3])*(samples[(l+1)*n+i]-cfg[base+5+l*3]);
            const double denom=cfg[base+3+l*3]*cfg[base+6+l*3];
            cfg[base+4+l*3]=float(std::clamp(denom>1e-14?cov/n/denom:1.,-1.,1.));
        }
    }
    return cfg;
}
inline float sample(const Bank& b,const std::vector<float>& cfg,int ch,float d,float x,float y,uint32_t seed) {
    const int base=1+ch*(2+levels*3);
    const float at=std::clamp(d/cfg[base],0.f,1.f)*(levels-1);
    const int l=std::min(int(at),levels-2);const float t=at-l;
    const float a=density(b,ch,l,x,y,cfg[160],seed)-cfg[base+2+l*3];
    const float z=density(b,ch,l+1,x,y,cfg[160],seed)-cfg[base+5+l*3];
    const float s0=cfg[base+3+l*3],s1=cfg[base+6+l*3],rho=cfg[base+4+l*3];
    const float target=(1-t)*s0*s0+t*s1*s1;
    const float actual=(1-t)*(1-t)*s0*s0+t*t*s1*s1+2*t*(1-t)*rho*s0*s1;
    return d+std::lerp(a,z,t)*std::sqrt(actual>1e-14f?target/actual:1.f)*cfg[base+1];
}
} // namespace spk::film_grain
