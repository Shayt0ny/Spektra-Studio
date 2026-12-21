#include "../src/io/raw_camera.hpp"
#include <cmath>
#include <memory>
#include <iostream>
struct Camera : spk::io::detail::CameraLibRaw {
    using CameraLibRaw::adobe_coeff;
    int native_coeff(unsigned make, const char* model) { return LibRaw::adobe_coeff(make, model); }
    bool uncalibrated() const { return libraw_internal_data.internal_output_params.raw_color; }
};
int main() {
    // LibRaw prefix matching must not select the Mark II row for Mark III.
    constexpr float r6iii[3][3]={{.8309f,-.1786f,-.1095f},{-.4851f,1.2736f,.2353f},{-.0956f,.1911f,.5534f}};
    constexpr float r6ii[3][3]={{.9539f,-.2795f,-.1224f},{-.4175f,1.1998f,.2458f},{-.0465f,.1755f,.6048f}};
    for (const auto* name : {"EOS R6 Mark III", "EOS R6 Mark II"}) {
        auto raw=std::make_unique<Camera>();raw->imgdata.idata.colors=3;
        if (!raw->adobe_coeff(LIBRAW_CAMERAMAKER_Canon,name) || raw->uncalibrated()) return 10;
        const auto& expected=std::strcmp(name,"EOS R6 Mark III")==0?r6iii:r6ii;
        for(unsigned r=0;r<3;++r)for(unsigned c=0;c<3;++c)
            if(std::abs(raw->imgdata.color.cam_xyz[r][c]-expected[r][c])>1e-6f) {
                std::cerr<<name<<" selected the wrong colour matrix at "<<r<<","<<c<<"\n";return 11;
            }
    }
    auto fuji=std::make_unique<Camera>();fuji->imgdata.idata.colors=3;
    if(!fuji->adobe_coeff(LIBRAW_CAMERAMAKER_Fujifilm,"X-E5")||fuji->uncalibrated())return 12;
    constexpr float xe5[3][3]={{1.1809f,-.5358f,-.1141f},{-.4248f,1.2164f,.2343f},{-.0514f,.1097f,.5848f}};
    for(unsigned r=0;r<3;++r)for(unsigned c=0;c<3;++c)
        if(std::abs(fuji->imgdata.color.cam_xyz[r][c]-xe5[r][c])>1e-6f)return 13;
    // Outside the exact non-DNG three-channel model, retain the decoder's
    // own result; the candidate already has a native X-E5 table entry.
    for(unsigned scenario=0;scenario<4;++scenario) {
        auto raw=std::make_unique<Camera>(),native=std::make_unique<Camera>();
        for(auto* camera:{raw.get(),native.get()}) {
            camera->imgdata.idata.colors=scenario==0?4:3;
            camera->imgdata.idata.dng_version=scenario==1?0x01040000:0;
        }
        const unsigned make=scenario==2?LIBRAW_CAMERAMAKER_Canon:LIBRAW_CAMERAMAKER_Fujifilm;
        const char* model=scenario==3?"X-E5-unknown":"X-E5";
        if(raw->adobe_coeff(make,model)!=native->native_coeff(make,model) ||
           std::memcmp(raw->imgdata.color.cam_xyz,native->imgdata.color.cam_xyz,sizeof(raw->imgdata.color.cam_xyz)))return 14;
    }
    for (const auto* name : {"GFX100RF", "GFX 100RF"}) {
        auto raw = std::make_unique<Camera>();
        raw->imgdata.idata.colors = 3;
        if (!raw->adobe_coeff(LIBRAW_CAMERAMAKER_Fujifilm, name) || raw->uncalibrated()) return 1;
        if (std::abs(raw->imgdata.color.cam_xyz[0][0] - 1.2806f) > 1e-6f) return 2;
        for (auto& row : raw->imgdata.color.rgb_cam)
            for (float v : row) if (!std::isfinite(v)) return 3;
    }
    auto raw = std::make_unique<Camera>();
    raw->imgdata.idata.colors = 3;
    if (raw->adobe_coeff(LIBRAW_CAMERAMAKER_Fujifilm, "GFX100RF-unknown")) return 4;
    if (raw->adobe_coeff(LIBRAW_CAMERAMAKER_Canon, "GFX100RF")) return 5;
    for(const auto* name:{"DC-ZS300","DC-TZ300","DC-TX3"}) {
        raw=std::make_unique<Camera>();raw->imgdata.idata.colors=3;
        if(!raw->adobe_coeff(LIBRAW_CAMERAMAKER_Panasonic,name)||raw->uncalibrated())return 6;
        if(std::abs(raw->imgdata.color.cam_xyz[0][0]-.7790f)>1e-6f||std::abs(raw->imgdata.color.cam_xyz[1][1]-1.1870f)>1e-6f)return 7;
    }
    raw=std::make_unique<Camera>();raw->imgdata.idata.colors=3;
    if(raw->adobe_coeff(LIBRAW_CAMERAMAKER_Panasonic,"DC-ZS300-unknown")||raw->adobe_coeff(LIBRAW_CAMERAMAKER_Sony,"DC-ZS300"))return 8;
    std::cout << "R6 III/II matrices, X-E5/GFX100RF/Panasonic calibration and exact model boundaries passed\n";
}
