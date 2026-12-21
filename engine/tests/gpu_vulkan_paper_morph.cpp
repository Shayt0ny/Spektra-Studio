// Existing fitted paper chemistry exposed through the print-layer boundary.
// Owned synthetic ramps; profile files/models are never rewritten.
#include "pipeline/view.hpp"
#include "core/curves.hpp"
#include "core/params.hpp"
#include "core/profile.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <memory>
#include <stdexcept>
#include <vector>
using namespace spk;
namespace {
void check(bool v,const std::string& why){if(!v)throw std::runtime_error(why);}
Json parse(const char* text){Json out;std::string e;check(Json::parse(text,out,e),e);return out;}
using Engine=std::unique_ptr<spk_engine,decltype(&spk_engine_destroy)>;
using Session=std::unique_ptr<spk_session,decltype(&spk_session_release)>;
Json state(spk_session* s){char* text=nullptr;check(spk_get_params(s,&text)==SPK_OK,spk_last_error(nullptr));Json out=parse(text);spk_string_free(text);return out;}
void set(spk_session* s,const char* delta){check(spk_set_params(s,delta,nullptr)==SPK_OK,spk_last_error(nullptr));}
std::vector<uint16_t> render(spk_session* s,bool* negative=nullptr){spk_result r{};check(spk_reprint(s,"full",&r)==SPK_OK,spk_last_error(nullptr));
 std::vector<uint16_t> pixels(r.rgba16,r.rgba16+size_t(r.width)*r.height*4);if(negative)*negative=r.negative_was_cached!=0;spk_result_free(&r);return pixels;}
void exercise(const std::string& resources,bool cpu){
 Engine engine(cpu?view::create_cpu_engine(resources.c_str()):spk_engine_create(resources.c_str(),nullptr),spk_engine_destroy);check(bool(engine),spk_last_error(nullptr));
 check(parse(spk_capabilities(engine.get())).at("backend").at("paper_development").as_bool(),"paper capability missing");
 const auto schema=parse(spk_params_schema(engine.get()));
 for(const char* name:{"print_contrast","developer_exhaustion"}){
  bool found=false;for(const auto& f:schema.at("fields").items())if(f.at("name").as_string()==name){
   found=true;const bool contrast=std::strcmp(name,"print_contrast")==0;
   check(f.at("layer").as_string()=="print"&&!f.at("live").as_bool(),"paper adjustment is not a print rebuild");
   check(f.at("type").as_string()=="float"&&f.at("path").as_string()==std::string("print_render.density_curves_morph.")+(contrast?"gamma_factor":"developer_exhaustion"),"paper schema path/type mismatch");
   check(f.at("default").as_double()==(contrast?1.:0.)&&f.at("range").items().size()==2&&f.at("range").items()[0].as_double()==(contrast?.6:0.)&&f.at("range").items()[1].as_double()==(contrast?1.6:1.),"paper schema default/range mismatch");
  }
  check(found,std::string("missing paper adjustment: ")+name);
 }
 constexpr uint32_t w=129,h=9;std::vector<float> pixels(w*h*3);
 for(uint32_t y=0;y<h;++y)for(uint32_t x=0;x<w;++x)for(uint32_t c=0;c<3;++c)pixels[(y*w+x)*3+c]=float(.184*std::exp2(-4.+8.*x/(w-1))*(y<3?1.:(c==y%3?1.35:.85)));
 const spk_image image{pixels.data(),w,h,3};
 const char* papers[]={"kodak_portra_endura","kodak_supra_endura","kodak_ultra_endura","kodak_endura_premier","kodak_ektacolor_edge","fujifilm_crystal_archive_typeii","kodak_2383","kodak_2393","ilford_multigrade_iv_rc","research_fujicolor_maxima"};
 for(const char* paper:papers){
  const bool bw=std::strcmp(paper,"ilford_multigrade_iv_rc")==0;
  Json p=parse("{\"auto_exposure\":false,\"grain_active\":false,\"halation_active\":false,\"glare_active\":false,\"scanner_unsharp_amount\":0}");
  p.set("film_stock",Json(std::string(bw?"kodak_tri_x_400":"kodak_portra_400")));p.set("print_stock",Json(std::string(paper)));
  Session s(spk_open(engine.get(),&image,p.dump().c_str(),nullptr),spk_session_release);check(bool(s),spk_last_error(engine.get()));
  const auto original=render(s.get());set(s.get(),"{\"print_contrast\":1,\"developer_exhaustion\":0}");bool negative=false;
  check(render(s.get(),&negative)==original&&negative,"default paper controls changed pixels or negative cache");
  set(s.get(),"{\"print_contrast\":1.3}");const auto contrast=render(s.get(),&negative);check(negative&&contrast!=original,std::string(paper)+": contrast missing or negative rebuilt");
  set(s.get(),"{\"print_contrast\":1,\"developer_exhaustion\":0.65}");const auto exhausted=render(s.get(),&negative);check(negative&&exhausted!=original,std::string(paper)+": exhaustion missing or negative rebuilt");
  set(s.get(),"{\"print_contrast\":1,\"developer_exhaustion\":0}");check(render(s.get(),&negative)==original&&negative,"paper reset failed exact recovery");
  for(const char* endpoint:{"{\"print_contrast\":0.6,\"developer_exhaustion\":1}","{\"print_contrast\":1.6,\"developer_exhaustion\":0}"}){
   set(s.get(),endpoint);check(!render(s.get(),&negative).empty()&&negative,"paper endpoint failed or rebuilt negative");
  }
  set(s.get(),"{\"print_contrast\":1,\"developer_exhaustion\":0}");
  const auto before=state(s.get()).dump();for(const char* bad:{"{\"print_contrast\":0.59}","{\"print_contrast\":1.61}","{\"developer_exhaustion\":-0.01}","{\"developer_exhaustion\":1.01}","{\"print_contrast\":true}"}){
   check(spk_set_params(s.get(),bad,nullptr)==SPK_ERR_USER,"invalid paper control accepted");check(state(s.get()).dump()==before,"invalid paper control mutated state");}
  check(render(s.get())==original,"invalid paper control changed cached output");
  for(const char* bypass:{"{\"scan_film\":true}","{\"scan_film\":false,\"digital_intermediate\":true}"}){
   if(bw&&std::strstr(bypass,"digital_intermediate"))continue;
   set(s.get(),bypass);const auto plain=render(s.get());set(s.get(),"{\"print_contrast\":1.4,\"developer_exhaustion\":0.8}");check(render(s.get(),&negative)==plain&&negative,"paper controls leaked into scan/DI");
   set(s.get(),"{\"print_contrast\":1,\"developer_exhaustion\":0}");
  }
  std::printf("paper %s %s: identity, effects, cache, bounds, scan/DI passed\n",paper,cpu?"CPU":"GPU");
 }
 Profile profile;std::string error;check(load_profile(resources,"kodak_portra_endura",profile,error),error);
 const auto centers=profile.data.model.centers,amplitudes=profile.data.model.amplitudes,sigmas=profile.data.model.sigmas,measured=profile.data.density_curves;
 PrintCurvesMorphParams settings;Vec base,changed;const Vec zero{0.};
 check(print_curves_morph(zero,profile.data.model,settings,false,base,error),error);settings.active=true;settings.developer_exhaustion=.8;
 check(print_curves_morph(zero,profile.data.model,settings,false,changed,error),error);
 for(size_t c=0;c<base.size();++c)check(std::abs(base[c]-changed[c])<1e-8,"developer exhaustion moved D(0)");
 check(centers==profile.data.model.centers&&amplitudes==profile.data.model.amplitudes&&sigmas==profile.data.model.sigmas&&measured==profile.data.density_curves,"paper model or measurements were mutated");
 auto unsupported=profile.data.model;unsupported.n_layers=2;
 check(!print_curves_morph(zero,unsupported,settings,false,changed,error)&&error.find("three-layer")!=std::string::npos,"unsupported fitted chemistry model was accepted");
 Params p;apply_delta(p,parse("{\"print_contrast\":1,\"developer_exhaustion\":0}"));check(!p.print_render.density_curves_morph.active,"neutral wire activated paper morph");
 apply_delta(p,parse("{\"print_contrast\":1.2}"));check(p.print_render.density_curves_morph.active&&!delta_touches_shoot(parse("{\"print_contrast\":1.2}")),"paper control derivation/layer failed");
 apply_delta(p,parse("{\"print_contrast\":1}"));check(!p.print_render.density_curves_morph.active,"reset left paper morph active");
}
}
int main(int argc,char** argv){try{check(argc==2||argc==3,"resources required");exercise(argv[1],argc==3&&std::strcmp(argv[2],"--cpu")==0);return 0;}catch(const std::exception& e){std::fprintf(stderr,"%s\n",e.what());return 1;}}
