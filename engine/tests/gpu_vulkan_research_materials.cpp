// Numerical gates for explicitly provisional profiles; no claim of measured
// material parity. Also exposes an offline Hanatos neutral-probe calibration.
#include "pipeline/view.hpp"
#include "core/hanatos.hpp"
#include "core/printing.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <memory>
#include <stdexcept>
#include <vector>
using namespace spk;
namespace {
void check(bool ok,const std::string& e){if(!ok)throw std::runtime_error(e);}
const char* films[]={"research_double_x_5222","research_phoenix_200_gen1","research_instax_mini","research_polaroid_600_legacy",
 "research_ilford_ortho_plus_80","research_fujifilm_velvia_50","research_ilford_delta_3200"};
void calibrate(const std::string& dir){
 std::string e;Blob blob;Colour colour;
 check(blob.open(dir+"/spektrafilm_constants.bin",e)&&colour.init(blob,e),e);
 Json result=Json::object();
 for(auto id:films){Profile f;check(load_profile(dir,id,f,e),e);Vec sensitivity,lut;size_t side=0;SettingsParams settings;CameraParams camera;GamutCompressSpec compress;compress.active=false;
  check(film_sensitivity(colour,blob,f,camera,sensitivity,e)&&build_tc_lut(colour,blob,f,settings,compress,sensitivity,lut,side,e),e);
  Mat3 m;check(tc_b_matrix(colour,blob,"ProPhoto RGB",f.info.reference_illuminant,m,e),e);
  const double rgb[]={.184,.184,.184};double xyz[3];m.apply(rgb,xyz);const double b=xyz[0]+xyz[1]+xyz[2];
  const double xy[]={xyz[0]/b,xyz[1]/b};double tc[2],raw[3];tri2quad(xy,tc);lut2d_cubic_host(lut,side,tc,raw);
  Json row=Json::array();for(auto v:raw)row.push(Json(v*b));result.set(id,row);
 }
 std::puts(result.dump().c_str());
}
int code(const view::Result& r,size_t p,size_t c){size_t i=p*8+c*2;return int(r.pixels[i])|int(r.pixels[i+1])<<8;}
}
int main(int argc,char** argv){try{
 check(argc==2||argc==3,"usage: spk_vulkan_research_materials resources [--calibrate]");
 if(argc==3){check(std::string(argv[2])=="--calibrate","unknown flag");calibrate(argv[1]);return 0;}
 {
  for(auto id:{"research_ilford_fb_warmtone","research_ilford_art_300"}) {Profile removed;std::string e;check(!load_profile(argv[1],id,removed,e),"retired paper remains in staged resources");}
  // Independent AF3-076E p3 reflection-density readings, C/M/Y array order.
  // T-600 deliberately borrows these dye shapes; this checks that proxy's
  // stated source, not a claim that Polaroid dye measurements were recovered.
  struct DyeReading {size_t wavelength,channel;double density;};
  const DyeReading source_dyes[]={{400,2,.53},{475,2,.95},{500,2,.69},{550,0,.36}};
  for(auto id:{"research_instax_mini","research_polaroid_600_legacy"}) {
   Profile instant;std::string e;check(load_profile(argv[1],id,instant,e),e);
   for(const auto& reading:source_dyes){
    const size_t row=(reading.wavelength-380)/5;
    check(std::abs(instant.data.channel_density[row*3+reading.channel]-reading.density)<=.05,
          std::string(id)+": Instax source dye-chart reading differs at "+std::to_string(reading.wavelength)+" nm");
   }
  }
  Profile ortho,delta,velvia,old_velvia;std::string e;
  check(load_profile(argv[1],"research_ilford_ortho_plus_80",ortho,e)&&load_profile(argv[1],"research_ilford_delta_3200",delta,e)&&
        load_profile(argv[1],"research_fujifilm_velvia_50",velvia,e)&&load_profile(argv[1],"fujifilm_velvia_100",old_velvia,e),e);
  const size_t green=(540-380)/5,red=(630-380)/5;
  check(ortho.data.log_sensitivity[red*3]<ortho.data.log_sensitivity[green*3]-8,"ortho invented red sensitivity");
  check(delta.data.log_sensitivity[red*3]>delta.data.log_sensitivity[green*3]-1,"Delta lost panchromatic red response");
  check(velvia.info.type=="positive"&&velvia.info.support=="film"&&velvia.info.densitometer=="status_A","Velvia became an instant receiving layer");
  check(velvia.data.log_sensitivity!=old_velvia.data.log_sensitivity&&velvia.data.density_curves!=old_velvia.data.density_curves,"Velvia 50 reused Velvia 100 arrays");
  check(velvia.data.density_curves[0]>velvia.data.density_curves[velvia.data.density_curves.size()-3]+1,"Velvia reversal density direction wrong");
  check(delta.data.density_curves!=ortho.data.density_curves,"two distinct Ilford processes collapsed to one curve");
 }
 std::unique_ptr<spk_engine,decltype(&spk_engine_destroy)> engine(spk_engine_create(argv[1],nullptr),spk_engine_destroy);check(bool(engine),spk_last_error(nullptr));
 const char* papers[]={"ilford_multigrade_iv_rc","kodak_portra_endura","research_fujicolor_maxima"};
 constexpr unsigned w=128,h=32;std::vector<float> pixels(w*h*3);
 for(unsigned y=0;y<h;++y)for(unsigned x=0;x<w;++x)for(unsigned c=0;c<3;++c)pixels[(y*w+x)*3+c]=float(.184*std::pow(2.,-5.+10.*x/(w-1)));
 const spk_image image{pixels.data(),w,h,3};
 for(unsigned fi=0;fi<7;++fi)for(unsigned pi=0;pi<3;++pi){
  const bool mono=fi==0||fi==4||fi==6,instant=fi==2||fi==3,positive=instant||fi==5;
  if((mono&&pi>=1)||(!mono&&pi<1)||(positive&&pi!=1))continue;
  Json p=Json::object();p.set("film_stock",Json(std::string(films[fi])));p.set("print_stock",Json(std::string(papers[pi])));
  for(auto key:{"grain_active","glare_active","halation_active","dir_couplers_active","auto_exposure","scanner_white_correction","scanner_black_correction"})p.set(key,Json(false));
  p.set("scan_film",Json(positive));p.set("scanner_unsharp_amount",Json(0.));p.set("c_filter_neutral",Json(0.));p.set("m_filter_neutral",Json(0.));p.set("y_filter_neutral",Json(mono?68.:0.));
  std::unique_ptr<spk_session,decltype(&spk_session_release)> s(spk_open(engine.get(),&image,p.dump().c_str(),nullptr),spk_session_release);check(bool(s),spk_last_error(engine.get()));
  view::Request q;q.instant_paper=false;q.target_space="sRGB";q.rgba16=true;q.adjustments=Json::object();q.adjustments.set("enabled",Json(false));view::Result r;std::string e;
  check(view::render(s.get(),q,r,e),e);check(r.width==w&&r.height==h,"research shape changed");
  check(code(r,w-1,1)-code(r,0,1)>5000,"research ramp flat/inverted");
  for(unsigned x=1;x<w;++x)check(code(r,x,1)>=code(r,x-1,1)-32,"research neutral ramp reversed locally");
  if(mono){int spread=0;for(unsigned x=0;x<w;++x)spread=std::max({spread,std::abs(code(r,x,0)-code(r,x,1)),std::abs(code(r,x,2)-code(r,x,1))});
   std::printf("silver neutral spread %d codes\n",spread);check(spread<132,"tone-only silver study invented a cast");}
  view::Result cached;check(view::render(s.get(),q,cached,e)&&cached.pixels==r.pixels&&cached.print_cached,"research cache changed picture");
  q.export_intent=true;check(view::render(s.get(),q,cached,e)&&cached.pixels==r.pixels,"research preview/export mismatch");
  if(instant){
   check(spk_set_params(s.get(),"{\"scan_film\":false,\"digital_intermediate\":true}",nullptr)!=SPK_OK,"instant accepted a separate print/DI stage");
   char* text=nullptr;check(spk_get_params(s.get(),&text)==SPK_OK,spk_last_error(engine.get()));Json effective;check(Json::parse(text,effective,e),e);spk_string_free(text);
   check(effective.at("scan_film").as_bool()&&!effective.at("digital_intermediate").as_bool(),"instant received a second print/DI stage");
   check(spk_set_params(s.get(),"{\"overscan_active\":true}",nullptr)!=SPK_OK,"instant accepted a roll-film border");
   check(view::render(s.get(),q,cached,e)&&cached.pixels==r.pixels,"failed instant edge edit mutated the image");
  }
  std::printf("ok %s / %s, range %d..%d\n",films[fi],papers[pi],code(r,0,1),code(r,w-1,1));
 }
 std::puts("provisional profile numerical gates passed; material accuracy remains unverified");return 0;
}catch(const std::exception& e){std::fprintf(stderr,"research materials: %s\n",e.what());return 1;}}
