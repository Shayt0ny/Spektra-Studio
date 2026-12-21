// Test-only CPU draft experiment. No registration in the product or cache.
// Native FP64 generates a 33^3 log-input table; an isolated native loop tests
// the amortised exposure-feedback cost and its approximation error.
#include "spektrafilm/spk_engine.h"
#include "pipeline/view.hpp"
#include "core/json.hpp"
#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <memory>
#include <stdexcept>
#include <thread>
#include <vector>
using Clock=std::chrono::steady_clock;
using RGB=std::array<double,3>;
constexpr unsigned N=33,W=800,H=533;
constexpr double LO=-14,HI=4;
double elapsed(Clock::time_point start){return std::chrono::duration<double,std::milli>(Clock::now()-start).count();}
void check(bool okay,const char* message){if(!okay)throw std::runtime_error(message);}
struct Release{void operator()(spk_session* s)const{spk_session_release(s);}};
using Session=std::unique_ptr<spk_session,Release>;
Session open(spk_engine* engine,const std::vector<float>& pixels,unsigned w,unsigned h){
  spk_image image{pixels.data(),w,h,3};char* reply=nullptr;
  auto* s=spk_open(engine,&image,R"({"product_defaults":true,"film_stock":"kodak_portra_400","print_stock":"kodak_portra_endura","auto_exposure":false,"grain_active":false,"glare_active":false,"halation_active":false,"dir_couplers_active":false,"scanner_lens_blur":0,"scanner_unsharp_amount":0,"input_color_space":"ProPhoto RGB","input_cctf_decoding":false,"output_color_space":"ProPhoto RGB","preview_long_edge":800})",&reply);
  if(reply)spk_string_free(reply);check(s,spk_last_error(engine));return Session(s);
}
std::vector<RGB> render(spk_engine* engine,spk_session* s){
  spk_result result{};check(spk_render(s,"full",&result)==SPK_OK,spk_last_error(engine));
  std::vector<RGB> pixels(size_t(result.width)*result.height);
  for(unsigned y=0;y<result.height;y++)for(unsigned x=0;x<result.width;x++)for(unsigned c=0;c<3;c++)pixels[size_t(y)*result.width+x][c]=result.rgba16[(size_t(y)*result.row_stride_px+x)*4+c]/65535.;
  spk_result_free(&result);return pixels;
}
std::vector<RGB> apply(const std::vector<float>& input,const std::vector<RGB>& lut,double ev,size_t& outside){
  std::vector<RGB> out(input.size()/3);double gain=std::exp2(ev);
  for(size_t i=0;i<out.size();i++){
    unsigned lo[3];double f[3];bool clipped=false;
    for(unsigned c=0;c<3;c++){
      double v=input[3*i+c]*gain;clipped|=v<std::exp2(LO)||v>std::exp2(HI);
      double p=std::clamp((std::log2(std::max(v,1e-12))-LO)/(HI-LO)*(N-1),0.,double(N-1));
      lo[c]=std::min(unsigned(p),N-2);f[c]=p-lo[c];
    }
    outside+=clipped;
    for(unsigned a=0;a<2;a++)for(unsigned b=0;b<2;b++)for(unsigned c=0;c<2;c++){
      const double weight=(a?f[0]:1-f[0])*(b?f[1]:1-f[1])*(c?f[2]:1-f[2]);
      const auto& v=lut[(size_t(lo[0]+a)*N+lo[1]+b)*N+lo[2]+c];
      for(unsigned channel=0;channel<3;channel++)out[i][channel]+=weight*v[channel];
    }
  }return out;
}
int main(int argc,char** argv){try{
  check(argc==2,"resources path required");
  std::unique_ptr<spk_engine,decltype(&spk_engine_destroy)> engine(spk::view::create_cpu_engine(argv[1]),spk_engine_destroy);check(bool(engine),spk_last_error(nullptr));
  std::vector<float> grid(size_t(N)*N*N*3);
  for(unsigned r=0;r<N;r++)for(unsigned g=0;g<N;g++)for(unsigned b=0;b<N;b++){
    const size_t i=(size_t(r)*N+g)*N+b;
    for(unsigned c=0;c<3;c++)grid[i*3+c]=float(std::exp2(LO+(HI-LO)*(c==0?r:c==1?g:b)/(N-1)));
  }
  auto t=Clock::now();auto gridSession=open(engine.get(),grid,N,N*N);auto lut=render(engine.get(),gridSession.get());double bakeMs=elapsed(t);gridSession.reset();
  std::vector<float> source(size_t(W)*H*3);
  for(unsigned y=0;y<H;y++)for(unsigned x=0;x<W;x++){
    const double a=double(x)/(W-1),b=double(y)/(H-1);
    const RGB v={std::exp2(-10+13*a),std::exp2(-10+13*b),std::exp2(-10+13*std::fmod(a*.63+b*.77,1.))};
    for(unsigned c=0;c<3;c++)source[(size_t(y)*W+x)*3+c]=float(v[c]);
  }
  auto session=open(engine.get(),source,W,H);render(engine.get(),session.get());
  spk::Json report=spk::Json::object(),rows=spk::Json::array();
  report.set("hardware_threads",spk::Json(double(std::thread::hardware_concurrency())));report.set("bake_ms",spk::Json(bakeMs));
  report.set("width",spk::Json(double(W)));report.set("height",spk::Json(double(H)));report.set("grid",spk::Json(double(N)));
  report.set("production_enabled",spk::Json(false));
  for(unsigned pass=0;pass<2;pass++)for(double ev:{-1.,0.,1.}){
    char text[100];std::snprintf(text,sizeof(text),"{\"exposure_compensation_ev\":%.2f}",ev);char* reply=nullptr;
    std::vector<RGB> exact,approx;double nativeMs=0,lookupMs=0;size_t outside=0;
    const auto exactRun=[&]{auto start=Clock::now();check(spk_set_params(session.get(),text,&reply)==SPK_OK,spk_last_error(engine.get()));if(reply)spk_string_free(reply);reply=nullptr;exact=render(engine.get(),session.get());nativeMs=elapsed(start);};
    const auto fastRun=[&]{auto start=Clock::now();approx=apply(source,lut,ev,outside);lookupMs=elapsed(start);};
    if(pass%2){fastRun();exactRun();}else{exactRun();fastRun();}
    double sum=0,squared=0,maximum=0;std::vector<double> errors;errors.reserve(exact.size()*3);
    for(size_t i=0;i<exact.size();i++)for(unsigned c=0;c<3;c++){double d=std::abs(exact[i][c]-approx[i][c])*65535.;sum+=d;squared+=d*d;maximum=std::max(maximum,d);errors.push_back(d);}
    std::sort(errors.begin(),errors.end());spk::Json row=spk::Json::object();
    row.set("ev",spk::Json(ev));row.set("pass",spk::Json(double(pass)));row.set("native_ms",spk::Json(nativeMs));row.set("lookup_ms",spk::Json(lookupMs));
    row.set("mean_codes",spk::Json(sum/errors.size()));row.set("rms_codes",spk::Json(std::sqrt(squared/errors.size())));row.set("p99_codes",spk::Json(errors[size_t(errors.size()*.99)]));row.set("max_codes",spk::Json(maximum));row.set("outside_pixels",spk::Json(double(outside)));rows.push(std::move(row));
  }
  report.set("rows",std::move(rows));std::puts(report.dump().c_str());return 0;
}catch(const std::exception& error){std::fprintf(stderr,"%s\n",error.what());return 1;}}
