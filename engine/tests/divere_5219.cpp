// Synthetic only: no personal RAWs, shared edit stores or reference checkout.
#include "spektrafilm/spk_engine.h"
#include "colour.hpp"
#include <algorithm>
#include <cmath>
#include <iostream>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>
namespace {
void require(bool ok, const std::string& message) { if (!ok) throw std::runtime_error(message); }
using Session = std::unique_ptr<spk_session, decltype(&spk_session_release)>;
constexpr unsigned cell=32, patches=10;
std::string params(const std::string& extra="") {
    return R"({"film_stock":"kodak_vision3_500t","print_stock":"kodak_2383","input_color_space":"sRGB","input_cctf_decoding":false,"output_color_space":"sRGB","output_cctf_encoding":true,"auto_exposure":false,"grain_active":false,"glare_active":false,"halation_active":false,"dir_couplers_active":true)" + extra + "}";
}
std::vector<float> chart() {
    std::vector<float> data(cell*cell*patches*3);
    for(unsigned y=0;y<cell;++y)for(unsigned x=0;x<cell*patches;++x)for(unsigned c=0;c<3;++c){
        const auto p=x/cell;
        data[(y*cell*patches+x)*3+c] = p<6 ? float(.184*std::exp2(double(p)-3))
            : p==6 ? (c==1?1.f:0.f) : p==7 ? (c==1?.2f:.05f) : p==8 ? (c==2?.3f:.05f) : (c==0?1.f:0.f);
    }
    return data;
}
Session open(spk_engine* e,const std::vector<float>& data,const std::string& p) {
    spk_image image{data.data(),cell*patches,cell,3};
    Session s(spk_open(e,&image,p.c_str(),nullptr),spk_session_release);
    require(bool(s),std::string("open: ")+spk_last_error(e));return s;
}
std::vector<uint16_t> render(spk_engine* e,spk_session* s) {
    spk_result r{};auto status=spk_reprint(s,"full",&r);
    if(status!=SPK_OK){spk_result_free(&r);throw std::runtime_error(spk_last_error(e));}
    require(r.width==cell*patches&&r.height==cell&&r.rgba16,"unexpected output dimensions");
    std::vector<uint16_t> out(r.rgba16,r.rgba16+cell*cell*patches*4);spk_result_free(&r);return out;
}
double sample(const std::vector<uint16_t>& p,unsigned patch,unsigned channel){return p[((cell/2)*cell*patches+patch*cell+cell/2)*4+channel]/65535.;}
void set(spk_engine* e,spk_session* s,const char* delta){require(spk_set_params(s,delta,nullptr)==SPK_OK,spk_last_error(e));}
}
int main(int argc,char**argv){try{
    require(argc==2,"usage: spk_divere_5219 <resources>");
    std::unique_ptr<spk_engine,decltype(&spk_engine_destroy)> e(spk_engine_create(argv[1],nullptr),spk_engine_destroy);
    require(bool(e),spk_last_error(nullptr));auto pixels=chart();
    auto old=open(e.get(),pixels,params());auto reference=render(e.get(),old.get());
    auto s=open(e.get(),pixels,params(R"(,"divere_inversion":true)"));auto neutral=render(e.get(),s.get());
    require(spk_scene_latitude(s.get(),"{}",nullptr)==SPK_ERR_USER,"scan reported an uncalibrated paper latitude");
    for(unsigned p=0;p<6;++p){double lo=1,hi=0;for(unsigned c=0;c<3;++c){auto v=sample(neutral,p,c);lo=std::min(lo,v);hi=std::max(hi,v);}
        require(hi-lo<.002,"neutral wedge has a channel cast");if(p)require(sample(neutral,p,1)>sample(neutral,p-1,1),"wedge is not monotonic");}
    // Green must remain green in the neutral scan; never achieve this by
    // simply desaturating every colour to the neutral axis.
    require(sample(neutral,6,1)>sample(neutral,6,0)+.25,"pure green shifted towards yellow");
    require(sample(neutral,7,1)>sample(neutral,7,0)+.1,"moderate green lost colour separation");
    require(sample(neutral,8,2)>sample(neutral,8,0)+.1,"blue lost colour separation");
    require(sample(neutral,9,0)>2.5*sample(neutral,9,1),"pure red shifted towards orange");
    set(e.get(),s.get(),R"({"print_stock":"kodak_portra_endura","glare_active":true,"extended_dynamic_range":true})");
    require(render(e.get(),s.get())==neutral,"scan was changed by a second paper/EDR/glare pass");
    set(e.get(),s.get(),R"({"film_input_illuminant":"D65"})");auto daylight=render(e.get(),s.get());
    require(sample(daylight,3,2)>sample(daylight,3,0)+.03,"scene daylight cast was balanced away");
    set(e.get(),s.get(),R"({"film_input_illuminant":"T"})");require(render(e.get(),s.get())==neutral,"T reference differs from balanced input");
    set(e.get(),s.get(),R"({"divere_density_gamma":2.2})");auto contrast=render(e.get(),s.get());
    require(std::abs(sample(contrast,3,1)-sample(neutral,3,1))<.002,"density gamma moved the grey anchor");
    require(sample(contrast,5,1)>sample(neutral,5,1)+.02,"density gamma did not affect contrast");
    set(e.get(),old.get(),R"({"divere_inversion":false,"film_input_illuminant":"D65","divere_density_gamma":2.2})");
    require(render(e.get(),old.get())==reference,"off mode changed the legacy print");
    require(spk_set_params(s.get(),R"({"film_input_illuminant":"bogus"})",nullptr)!=SPK_OK,"invalid illuminant accepted");
    auto bad=pixels;for(auto&v:bad)v=float(v<=.0031308?12.92*v:1.055*std::pow(v,1/2.4)-.055);
    auto encoded=params(R"(,"divere_inversion":true)"),key=std::string("\"input_cctf_decoding\":false");encoded.replace(encoded.find(key),key.size(),"\"input_cctf_decoding\":true");
    auto enc=open(e.get(),bad,encoded);auto same=render(e.get(),enc.get());
    unsigned maxdiff=0;for(size_t i=0;i<same.size();++i)maxdiff=std::max(maxdiff,unsigned(std::abs(int(same[i])-int(neutral[i]))));
    require(maxdiff<=12,"encoded and linear representations rendered differently");
    spk::Blob blob; spk::Colour colour; std::string error; spk::Mat3 matrix;
    require(blob.open(std::string(argv[1])+"/spektrafilm_constants.bin",error)&&colour.init(blob,error),error);
    require(colour.matrix_RGB_to_RGB("sRGB","ProPhoto RGB","CAT16",matrix,error),error);
    auto wide=pixels;
    for(size_t i=0;i<wide.size();i+=3){const double rgb[3]={pixels[i],pixels[i+1],pixels[i+2]};double converted[3];matrix.apply(rgb,converted);for(int c=0;c<3;++c)wide[i+c]=float(converted[c]);}
    auto wide_params=params(R"(,"divere_inversion":true)");key="\"input_color_space\":\"sRGB\"";
    wide_params.replace(wide_params.find(key),key.size(),"\"input_color_space\":\"ProPhoto RGB\"");
    auto wide_session=open(e.get(),wide,wide_params);auto wide_result=render(e.get(),wide_session.get());
    unsigned wide_diff=0;for(size_t i=0;i<wide_result.size();++i)wide_diff=std::max(wide_diff,unsigned(std::abs(int(wide_result[i])-int(neutral[i]))));
    // The baked RGB matrices and their inverses are independently rounded.
    // 32/65535 bounds that representation error below 0.0005 encoded RGB.
    require(wide_diff<=32,"input colour-space representation changed the scan: " + std::to_string(wide_diff) + " u16");
    std::cout<<"PASS: neutral wedge, RGB separation, scene daylight, reference WB, print bypass, gamma anchor, legacy off, encoded/linear (max "<<maxdiff<<" u16), sRGB/ProPhoto invariance (max "<<wide_diff<<" u16)\n";
    return 0;
}catch(const std::exception&e){std::cerr<<"FAIL: "<<e.what()<<'\n';return 1;}}
