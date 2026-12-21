// The gates exercise appearance-relevant invariants, not golden noise pixels.
#include "core/film_grain.hpp"
#include "gpu/gpu.hpp"
#include "gpu_vulkan_read.hpp"
#include "spektrafilm/spk_engine.h"
#include "pipeline/view.hpp"
#include <cstdio>
#include <fstream>
#include <stdexcept>
using namespace spk;
namespace {
void check(bool ok,const std::string& why) {if(!ok)throw std::runtime_error(why);}
struct Stats {double mean=0,sd=0,skew=0;};
Stats stats(const std::vector<float>& a) {
    Stats s;for(float x:a){check(std::isfinite(x),"nonfinite output");s.mean+=x;}s.mean/=a.size();
    double m2=0,m3=0;for(float x:a){double d=x-s.mean;m2+=d*d;m3+=d*d*d;}
    s.sd=std::sqrt(m2/a.size());s.skew=m3/a.size()/std::pow(s.sd,3);return s;
}
double correlation(const std::vector<float>& a,const std::vector<float>& b) {
    auto sa=stats(a),sb=stats(b);double cov=0;
    for(size_t i=0;i<a.size();++i)cov+=(a[i]-sa.mean)*(b[i]-sb.mean);
    return cov/a.size()/sa.sd/sb.sd;
}
std::vector<float> render(gpu::Gpu* gpu,const film_grain::Bank& bank,const gpu::BufferRef& tiles,
                         uint32_t w,uint32_t h,float pitch,float d,uint32_t seed,std::string& e) {
    auto cfg=film_grain::configuration(bank,pitch);
    std::vector<float> src(w*h*3,d),guard(w*h*3+19,-12345.f);
    auto in=gpu->upload(src.data(),src.size()*4,e),config=gpu->upload(cfg.data(),cfg.size()*4,e);
    auto out=gpu->upload(guard.data(),guard.size()*4,e);const uint32_t meta[3]={w,h,seed};
    check(in&&config&&out,e);
    check(gpu->dispatch("spk_grain_film",{gpu::Arg::buf(in),gpu::Arg::buf(tiles),gpu::Arg::buf(config),
        gpu::Arg::inline_bytes(meta,3),gpu::Arg::buf(out)},w*h,e)&&gpu->flush(e),e);
    std::vector<float> read;check(read_test_buffer(gpu,out,read,e),e);
    for(size_t i=src.size();i<guard.size();++i)check(read[i]==-12345.f,"kernel wrote past the requested frame");
    read.resize(src.size());
    for(uint32_t i:{0u,1u,127u,w*h-1})for(int ch=0;ch<3;++ch){
        const float expected=film_grain::sample(bank,cfg,ch,d,(i%w+.5f)*pitch,(i/w+.5f)*pitch,seed);
        check(std::abs(expected-read[i*3+ch])<.003f,"CPU/GPU film sampler mismatch");
    }
    return read;
}
void pipeline(const char* resources,const char* dump) {
    std::string error;std::unique_ptr<spk_engine,decltype(&spk_engine_destroy)> engine(spk_engine_create(resources,nullptr),spk_engine_destroy);
    check(bool(engine),"create engine failed");
    constexpr uint32_t width=769,height=257;
    std::vector<float> src(width*height*3,.18f);
    for(uint32_t y=0;y<height;++y)for(uint32_t x=0;x<width;++x)for(int ch=0;ch<3;++ch) {
        const float tones[3]={.025f,.18f,.65f};
        src[(y*width+x)*3+ch]=tones[std::min(2u,x/257)];
    }
    spk_image image{src.data(),width,height,3};
    std::unique_ptr<spk_session,decltype(&spk_session_release)> session(spk_open(engine.get(),&image,
        R"({"auto_exposure":false,"glare_active":false,"halation_active":false,"film_format_mm":4,"grain_model":"film"})",nullptr),spk_session_release);
    check(bool(session),spk_last_error(engine.get()));
    spk_result r{};
    check(spk_reprint(session.get(),"full",&r)==SPK_OK,spk_last_error(engine.get()));
    check(r.rgba16&&r.width==width&&r.height==height,"film grain did not reach the real render boundary");
    spk_result_free(&r);
    auto shown=[&](const char* delta,const char* label,bool cloud_finish=true) {
        check(spk_set_params(session.get(),delta,nullptr)==SPK_OK,spk_last_error(engine.get()));
        view::Request q;q.adjustments.set("enabled",Json(false));q.film_grain_chroma=cloud_finish;view::Result result;
        check(view::render(session.get(),q,result,error),error);
        if(dump){std::ofstream file(std::string(dump)+"-"+label+".rgba8",std::ios::binary);
            file.write(reinterpret_cast<const char*>(result.pixels.data()),result.pixels.size());}
        return result.pixels;
    };
    const auto film=shown("{}","film");
    if(dump)shown("{}","film-before",false);
    check(film==shown("{}","film-repeat"),"reprint changed the Film realization");
    const auto standard=shown(R"({"grain_model":"standard"})","standard");
    check(film==shown(R"({"grain_model":"film"})","film-return"),"switching back lost the session's coating");
    if(dump) {
        // Match delivered mid-grey luminance RMS as well as showing amount=1.
        // This makes a texture comparison possible without confusing it with
        // the two models' different tone-dependent grain amplitudes.
        auto rms=[](const auto& pixels) {
            double s=0,s2=0;size_t n=0;
            for(int y=16;y<241;++y)for(int x=280;x<490;++x) {
                const size_t i=(y*width+x)*4;
                const double v=(.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2])/255;
                s+=v;s2+=v*v;++n;
            }
            return std::sqrt(s2/n-(s/n)*(s/n));
        };
        double amount=rms(standard)/rms(film);std::vector<uint8_t> matched;
        for(int i=0;i<2;++i) {
            const std::string delta="{\"grain_amount\":"+std::to_string(amount)+"}";
            matched=shown(delta.c_str(),"film-matched");
            if(i==0)amount*=rms(standard)/rms(matched);
        }
        std::ofstream meta(std::string(dump)+"-matched.json");
        meta<<"{\"amount\":"<<amount<<",\"standard_rms\":"<<rms(standard)<<",\"film_rms\":"<<rms(film)
            <<",\"matched_rms\":"<<rms(matched)<<"}\n";
        shown("{}","film-matched-before",false);
    }
    const auto zero=shown(R"({"grain_amount":0})","zero");
    check(zero==shown(R"({"grain_active":false})","off"),"zero grain did not bypass the experiment");
    // The public parameter boundary must reject unknown identifiers, rather
    // than quietly falling back and claiming to show the experiment.
    Json invalid=Json::object();invalid.set("grain_model",Json(std::string("typo")));std::string param;
    check(!validate_delta(invalid,error,param)&&param=="grain_model","unknown grain model accepted");
    Json field=Json::object();field.set("grain_model",Json(std::string("film")));
    check(delta_touches_shoot(field)&&delta_needs_rebuild(field),"grain model reused a cached negative");
    check(spk_set_params(session.get(),R"({"film_stock":"kodak_tri_x_400","print_stock":"ilford_multigrade_iv_rc","grain_active":true,"grain_amount":1,"grain_sublayers_active":false})",nullptr)==SPK_OK,spk_last_error(engine.get()));
    spk_result bw{};check(spk_reprint(session.get(),"full",&bw)==SPK_OK,spk_last_error(engine.get()));spk_result_free(&bw);
}
}
int main(int argc,char**argv){try{
    check(argc>=2,"usage: spk_vulkan_grain_film <resources> [--different-coating | dump-prefix]");
    const bool broken=argc>2&&std::string(argv[2])=="--different-coating";
    std::string e;std::unique_ptr<gpu::Gpu> gpu(gpu::Gpu::create_vulkan(std::string(argv[1])+"/vulkan",e));check(bool(gpu),e);
    GrainParams g;const double dmax[3]={3,3,3};auto bank=film_grain::cached_bank(g,dmax,false);
    auto tiles=gpu->upload(bank->sums.data(),bank->sums.size()*4,e);check(bool(tiles),e);
    std::printf("Film bank %.2f MiB; density gains %.5f %.5f %.5f\n",bank->sums.size()*4./1048576,bank->gain[0],bank->gain[1],bank->gain[2]);
    auto fine=render(gpu.get(),*bank,tiles,256,256,1,.6f,9,e);
    auto repeat=render(gpu.get(),*bank,tiles,256,256,1,.6f,9,e);
    auto changed=render(gpu.get(),*bank,tiles,256,256,1,.6f,10,e);
    check(fine==repeat&&fine!=changed,"same seed / different seed contract failed");
    auto coarse=render(gpu.get(),*bank,tiles,128,128,2,.6f,broken?10:9,e);
    std::vector<float> averaged(coarse.size());
    for(int y=0;y<128;++y)for(int x=0;x<128;++x)for(int ch=0;ch<3;++ch){
        double t=0;for(int dy=0;dy<2;++dy)for(int dx=0;dx<2;++dx)t+=std::pow(10.,-fine[((y*2+dy)*256+x*2+dx)*3+ch]);
        averaged[(y*128+x)*3+ch]=float(-std::log10(t/4));
    }
    double corr=correlation(coarse,averaged);std::printf("Fine -> coarse light integration correlation %.6f\n",corr);
    check(corr>.90,"different resolutions do not sample the same film");
    std::vector<float> neighbor_a,neighbor_b;
    for(int y=0;y<256;++y)for(int x=0;x<255;++x){neighbor_a.push_back(fine[(y*256+x)*3]);neighbor_b.push_back(fine[(y*256+x+1)*3]);}
    check(correlation(neighbor_a,neighbor_b)>.15,"grain has no spatial cloud structure");
    render(gpu.get(),*bank,tiles,37,29,.5f,.6f,9,e);
    render(gpu.get(),*bank,tiles,37,29,280.f,.6f,9,e);
    double thin_skew=0,dense_skew=0;
    for(float density:{.08f,.6f,1.5f,2.8f}) {
        auto a=render(gpu.get(),*bank,tiles,257,263,4,density,71,e);
        auto s=stats(a);std::printf("D %.3f: mean %.6f sd %.6f skew %.6f\n",density,s.mean,s.sd,s.skew);
        check(std::abs(s.mean-density)<.015,"film grain moved the mean density");
        check(s.sd>.0001&&s.sd<.3,"film grain has no usable variation");
        if(density==.08f)thin_skew=s.skew;
        if(density==2.8f)dense_skew=s.skew;
        if(argc>2&&!broken){std::ofstream out(std::string(argv[2])+"-D"+std::to_string(density)+".rgb32",std::ios::binary);out.write(reinterpret_cast<char*>(a.data()),a.size()*4);}
    }
    check(thin_skew>.3&&thin_skew>dense_skew+.3,"density-dependent non-Gaussian character was lost");
    pipeline(argv[1],argc>2&&!broken?argv[2]:nullptr);
    std::puts("Film grain: seed, bounds, CPU/GPU, tone, physical-resolution, model-switch and bypass gates passed");
    return 0;
}catch(const std::exception& e){std::fprintf(stderr,"Film grain: %s\n",e.what());return 1;}}
