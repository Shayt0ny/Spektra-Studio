#include "camera_exposure.hpp"
#include <iostream>
#include <stdexcept>
#include <functional>

using namespace spkhost;
static void check(bool yes, const char* message) { if (!yes) throw std::runtime_error(message); }
using Image = std::function<double(double,double)>;
static double scene(double u, double v) {
    return .015 * std::exp2(4 * (.5 + .22 * std::sin(12*u) * std::cos(9*v) + .18 * std::sin(5*u+15*v) + .1*u));
}
static std::vector<float> samples(uint32_t width, uint32_t height, Image fn=scene) {
    const uint64_t pixels=uint64_t(width)*height;const size_t count=std::min<uint64_t>(pixels,kCameraReferenceSamples);
    std::vector<float> out(count*3);
    for(size_t i=0;i<count;i++) {
        const uint64_t p=((2*i+1)*pixels)/(2*count);
        const float y=float(fn((double(p%width)+.5)/width,(double(p/width)+.5)/height));
        for(size_t c=0;c<3;c++)out[i*3+c]=y;
    }
    return out;
}
static std::vector<uint8_t> jpeg(uint32_t width,uint32_t height,Image fn=scene) {
    std::vector<uint8_t> out(size_t(width)*height*4,255);
    for(uint32_t y=0;y<height;y++)for(uint32_t x=0;x<width;x++) {
        const double value=fn((x+.5)/width,(y+.5)/height);
        const double encoded=value<=.0031308?12.92*value:1.055*std::pow(value,1/2.4)-.055;
        const auto code=uint8_t(std::lround(std::clamp(encoded,0.,1.)*255));
        for(size_t c=0;c<3;c++)out[(size_t(y)*width+x)*4+c]=code;
    }
    return out;
}
static CameraExposureReference estimate(const std::vector<float>& raw,const std::vector<uint8_t>& ref,
        uint32_t sw=1024,uint32_t sh=768,uint32_t rw=768,uint32_t rh=576) {
    return estimate_camera_exposure(raw,sw,sh,ref.data(),ref.size(),rw,rh,true);
}
int main() {try {
    const auto raw=samples(1024,768);const auto original=raw;
    for(const double ev:{-1.,0.,1.}) {
        const auto ref=jpeg(768,576,[ev](double u,double v){return scene(u,v)*std::exp2(ev);});const auto copy=ref;
        const auto result=estimate(raw,ref);
        if(!result.available)std::cerr<<result.reason<<'\n';
        check(result.available&&std::abs(result.ev-ev)<.025,"known scene-linear gain was not recovered from the camera JPEG");
        check(result.sample_count>=512&&result.sample_count<=8192&&result.spread_ev<.05,"valid reference diagnostics are out of bounds");
        check(raw==original&&ref==copy,"reference analysis mutated its source or JPEG");
    }
    const auto valid=jpeg(768,576);
    check(!estimate(raw,jpeg(512,512),1024,768,512,512).available,"mismatched aspect ratios accepted");
    const auto slight=samples(1024,766);
    check(estimate(slight,valid,1024,766).available,"small RAW active-area ratio differences should remain usable");
    check(!estimate(samples(16,16),jpeg(64,64),16,16,64,64).available,"insufficient source samples accepted");
    check(!estimate(raw,jpeg(768,576,[](double,double){return 0.;})).available,"black-clipped JPEG accepted");
    check(!estimate(raw,jpeg(768,576,[](double,double){return 1.;})).available,"white-clipped JPEG accepted");
    check(!estimate(samples(1024,768,[](double,double){return .18;}),jpeg(768,576,[](double,double){return .18;})).available,"unverifiable flat reference accepted");
    check(!estimate(raw,jpeg(768,576,[](double u,double v){return scene(1-u,v);})).available,"shifted/mirrored JPEG accepted as the same framing");
    check(!estimate(raw,jpeg(768,576,[](double u,double v){return scene(.25+.5*u,.25+.5*v);})).available,"same-aspect crop accepted without spatial agreement");
    const Image wide=[](double u,double v){return .004*std::exp2(7*(.5+.5*std::sin(7*u)*std::cos(11*v)));};
    check(!estimate(samples(1024,768,wide),jpeg(768,576,[&](double u,double v){return std::pow(wide(u,v),.3);})).available,"nonlinear JPEG tone shaping accepted as a scalar gain");
    auto exposed=raw;for(float& value:exposed)value*=16;
    const auto boosted=estimate_camera_exposure(exposed,1024,768,valid.data(),valid.size(),768,576,true,&raw);
    check(boosted.available&&std::abs(boosted.ev+4)<.025,"RAW tone gain was mistaken for clipping of the original source");
    const auto key=camera_exposure_key("file1:mtime1","decode1",1024,768);
    check(key==camera_exposure_key("file1:mtime1","decode1",1024,768),"reference key was not stable");
    check(key!=camera_exposure_key("file1:mtime2","decode1",1024,768)&&key!=camera_exposure_key("file1:mtime1","decode2",1024,768),"source/decode changes did not invalidate reference identity");
    std::cout<<"PASS camera brightness: known gains, clipping/flat/crop/tone rejection, bounded immutable samples, RAW tone and source-key invalidation\n";return 0;
}catch(const std::exception& e){std::cerr<<e.what()<<'\n';return 1;}}
