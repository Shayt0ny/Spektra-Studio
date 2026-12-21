#pragma once
// User-invoked generated-chart check. No user image, recipe, selection or
// process-wide renderer preference participates. Only owned tiny sessions/files.
#include "image_io.hpp"
#include "output.hpp"
#include "platform.hpp"
#include "pipeline/view.hpp"
#include "core/json.hpp"
#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstring>
#include <filesystem>
#include <functional>
#include <memory>
#include <stdexcept>

namespace spkhost {
inline spk::Json run_self_test(spk_engine* current,const std::filesystem::path& resources,
                               const std::function<void()>& checkpoint){
    using spk::Json;
    Json report=Json::object(),entries=Json::array();bool passed=true;
    const auto add=[&](const std::string& name,const char* status,const std::string& detail,double elapsed){
        Json item=Json::object();item.set("name",Json(name));item.set("status",Json(std::string(status)));item.set("detail",Json(detail));item.set("ms",Json(elapsed));entries.push(std::move(item));if(std::string(status)=="failed")passed=false;
    };
    const auto check=[](bool valid,const std::string& error){if(!valid)throw std::runtime_error(error);};
    struct Temp {
        std::filesystem::path path;
        bool cleanup(){if(path.empty())return true;bool ok=true;std::error_code ec;for(const char* name:{"cpu.png","cpu.tif","current.png","current.tif"}){std::filesystem::remove(path/name,ec);ok&=!ec;}std::filesystem::remove(path,ec);ok&=!ec;if(ok)path.clear();return ok;}
        ~Temp(){cleanup();}
    } temp;
    std::string temporary_error;
    try{
        static std::atomic<uint64_t> serial{0};const auto base=std::filesystem::temp_directory_path();
        for(unsigned attempt=0;attempt<32;attempt++){
            auto candidate=base/("spektralab-self-test-"+std::to_string(std::chrono::steady_clock::now().time_since_epoch().count())+"-"+std::to_string(++serial));
            std::error_code ec;if(std::filesystem::create_directory(candidate,ec)){temp.path=std::move(candidate);break;}
        }
        if(temp.path.empty())temporary_error="Cannot create an owned temporary directory";
    }catch(const std::exception& e){temporary_error=e.what();}
    constexpr uint32_t width=160,height=120;std::vector<float> pixels(size_t(width)*height*3);
    for(uint32_t y=0;y<height;y++)for(uint32_t x=0;x<width;x++){
        const double ramp=.01+.7*double(x)/(width-1);const size_t i=(size_t(y)*width+x)*3;
        pixels[i]=float(ramp);pixels[i+1]=float(y<height/2?ramp:.02+.65*double(y)/(height-1));pixels[i+2]=float(y<height/2?ramp:.06+.4*double((x+y)%53)/52);
    }
    const auto exercise=[&](spk_engine* engine,const std::string& label){
        checkpoint();const auto started=std::chrono::steady_clock::now();std::string error;
        try{
            check(engine!=nullptr,"Engine is unavailable");
            spk_image image{pixels.data(),width,height,3};
            using Session=std::unique_ptr<spk_session,decltype(&spk_session_release)>;
            Session session(spk_open(engine,&image,"{\"auto_exposure\":false,\"grain_active\":false,\"glare_active\":false,\"halation_active\":false,\"input_color_space\":\"ProPhoto RGB\",\"input_cctf_decoding\":false}",nullptr),spk_session_release);
            check(bool(session),spk_last_error(engine));spk::view::Request request;request.tier="full";request.output_channels=3;request.target_space="sRGB";
            request.cancelled=[&](){checkpoint();return false;};spk::view::Result preview;
            check(spk::view::render(session.get(),request,preview,error),error);check(preview.width==width&&preview.height==height&&preview.pixels.size()==size_t(width)*height*3,"Unexpected preview size");
            const auto range=std::minmax_element(preview.pixels.begin(),preview.pixels.end());check(*range.second>*range.first,"Generated chart rendered as a constant image");
            add(label+"_render","passed",std::string(label=="cpu"?"Native CPU FP64":"Current selected device")+" generated-chart render",std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now()-started).count());
            request.export_intent=true;request.rgba16=true;spk::view::Result rendered;check(spk::view::render(session.get(),request,rendered,error),error);
            std::vector<uint16_t> rgb16(rendered.pixels.size()/2);std::memcpy(rgb16.data(),rendered.pixels.data(),rendered.pixels.size());
            std::vector<uint8_t> rgb8(rgb16.size());for(size_t i=0;i<rgb16.size();i++)rgb8[i]=uint8_t((uint32_t(rgb16[i])*255u+32767u)/65535u);
            std::vector<uint8_t> icc;check(icc_for("sRGB",resources,icc,error),error);
            for(bool tiff:{false,true}){
                checkpoint();const auto file_started=std::chrono::steady_clock::now();const auto step=label+(tiff?"_tiff":"_png");
                if(!temporary_error.empty()){add(step,"failed",temporary_error,0);continue;}
                try{
                    const auto file=temp.path/(label+(tiff?".tif":".png"));std::vector<uint8_t> encoded;
                    check(tiff?encode_tiff(rgb16.data(),width,height,16,icc,encoded,error):encode_png8(rgb8.data(),width,height,icc,encoded,error),error);
                    check(write_file_atomic(file,encoded,false,error),error);Rgba8 reread;std::string source;
                    check(thumbnail(file,width,reread,source,error),error);check(reread.width==width&&reread.height==height&&reread.rgba.size()==size_t(width)*height*4,"Read-back dimensions differ");
                    unsigned max_difference=0;for(size_t i=0;i<size_t(width)*height;i++)for(unsigned c=0;c<3;c++)max_difference=std::max(max_difference,unsigned(std::abs(int(rgb8[i*3+c])-int(reread.rgba[i*4+c]))));
                    check(max_difference<=3,"Read-back pixels differ from the generated export");
                    add(step,"passed",std::string(tiff?"TIFF16":"PNG8")+" written and read back; max 8-bit difference "+std::to_string(max_difference),std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now()-file_started).count());
                }catch(const std::exception& e){checkpoint();add(step,"failed",e.what(),std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now()-file_started).count());}
            }
        }catch(const std::exception& e){checkpoint();add(label+"_render","failed",e.what(),std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now()-started).count());}
    };
    using Engine=std::unique_ptr<spk_engine,decltype(&spk_engine_destroy)>;
    const auto resources_utf8=path_utf8(resources);
    Engine cpu(spk::view::create_cpu_engine(resources_utf8.c_str()),spk_engine_destroy);
    if(cpu)exercise(cpu.get(),"cpu");else add("cpu_render","failed",spk_last_error(nullptr),0);
    checkpoint();Json capabilities;std::string parse_error;
    if(current&&Json::parse(spk_capabilities(current),capabilities,parse_error)){
        report.set("backend",capabilities.at("backend"));
        if(capabilities.at("backend").at("processing_device").as_string()=="gpu")exercise(current,"current");
        else add("gpu_render","skipped","Current mode uses CPU; select a GPU and run again to check that device",0);
    }else add("current_device","failed","Current engine is unavailable",0);
    const bool cleaned=temp.cleanup();if(!cleaned)add("temporary_cleanup","failed","Could not remove all owned temporary check files",0);
    report.set("version",Json(1.));report.set("passed",Json(passed));report.set("entries",std::move(entries));
    report.set("width",Json(double(width)));report.set("height",Json(double(height)));report.set("uses_user_images",Json(false));report.set("temporary_files_removed",Json(cleaned));return report;
}
}
