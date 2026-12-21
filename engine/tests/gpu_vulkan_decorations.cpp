#include "pipeline/view.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>

namespace {
using namespace spk;
void check(bool ok, const std::string& e) { if (!ok) throw std::runtime_error(e); }
Json json(const char* s) { Json out; std::string e; check(Json::parse(s,out,e),e); return out; }
int code(const view::Result& r, size_t p, size_t c) {
    size_t i = 8*p+2*c; return int(r.pixels[i]) | int(r.pixels[i+1]) << 8;
}
int difference(const view::Result& a, const view::Result& b, size_t p) {
    int d=0; for(size_t c=0;c<3;++c) d=std::max(d,std::abs(code(a,p,c)-code(b,p,c))); return d;
}
void set(spk_session* s, const char* delta) {
    check(spk_set_params(s,delta,nullptr)==SPK_OK,spk_last_error(nullptr));
}
view::Result render(spk_session* s, const view::Request& q) {
    view::Result r;std::string e;check(view::render(s,q,r,e),e);return r;
}
} // namespace

int main(int argc,char** argv) {
    try {
        check(argc==2 || argc==3,"usage: spk_vulkan_decorations <resources> [dump-prefix]");
        using Engine=std::unique_ptr<spk_engine,decltype(&spk_engine_destroy)>;
        using Session=std::unique_ptr<spk_session,decltype(&spk_session_release)>;
        Engine engine(spk_engine_create(argv[1],nullptr),spk_engine_destroy);
        check(bool(engine),spk_last_error(nullptr));
        constexpr uint32_t w=1024,h=683;
        std::vector<float> pixels(size_t(w)*h*3,.184f);
        spk_image image{pixels.data(),w,h,3};
        const char* params=R"({"film_stock":"kodak_portra_400","print_stock":"kodak_portra_endura","grain_active":false,"glare_active":false,"halation_active":false,"auto_exposure":false,"scanner_unsharp_amount":0,"overscan_active":true,"overscan_format":"135","overscan_frame_seed":1234,"overscan_camera_seed":17,"date_imprint_active":false,"date_imprint_text":"26 11 02 18:45","date_imprint_corner":"br","date_imprint_size":1})";
        Session session(spk_open(engine.get(),&image,params,nullptr),spk_session_release);
        check(bool(session),spk_last_error(engine.get()));
        view::Request q;q.target_space="ProPhoto RGB";q.rgba16=true;q.adjustments=json(R"({"enabled":false})");
        const auto plain=render(session.get(),q);
        set(session.get(),R"({"date_imprint_active":true})");
        const auto baseline=render(session.get(),q);
        spk_result physical{};
        check(spk_render(session.get(),"full",&physical)==SPK_OK,spk_last_error(engine.get()));
        check(physical.width==baseline.width&&physical.height==baseline.height,"physical/view dimensions differ");
        int physical_error=0;
        for(uint32_t y=0;y<baseline.height;++y)for(uint32_t x=0;x<baseline.width;++x)for(size_t c=0;c<3;++c)
            physical_error=std::max(physical_error,std::abs(code(baseline,size_t(y)*baseline.width+x,c)-
                int(physical.rgba16[(size_t(y)*physical.row_stride_px+x)*4+c])));
        spk_result_free(&physical);
        std::printf("original physical pipeline vs desktop view: max RGB16 difference %d\n",physical_error);
        check(physical_error<=1,"desktop view replaced physical border/date exposure with an overlay");
        if(argc==3) {
            std::ofstream file(std::string(argv[2])+"-baseline.rgba16",std::ios::binary);
            file.write(reinterpret_cast<const char*>(baseline.pixels.data()),baseline.pixels.size());
        }
        char* text=nullptr;check(spk_overscan_geometry(session.get(),&text)==SPK_OK,spk_last_error(engine.get()));
        const Json layout=json(text);spk_string_free(text);
        const auto& corners=layout.at("gates").items().at(0).items();
        double x0=1,y0=1,x1=0,y1=0;
        for(size_t k=0;k<4;++k) {x0=std::min(x0,corners.at(2*k).as_double());x1=std::max(x1,corners.at(2*k).as_double());
            y0=std::min(y0,corners.at(2*k+1).as_double());y1=std::max(y1,corners.at(2*k+1).as_double());}
        std::vector<size_t> border,date;
        for(uint32_t y=0;y<baseline.height;++y)for(uint32_t x=0;x<baseline.width;++x) {
            const size_t p=size_t(y)*baseline.width+x;const double xx=double(x)/baseline.width,yy=double(y)/baseline.height;
            const int hi=std::max({code(baseline,p,0),code(baseline,p,1),code(baseline,p,2)});
            if((xx<x0-.01||xx>x1+.01||yy<y0-.01||yy>y1+.01)&&hi>1000&&hi<64000)border.push_back(p);
            if(xx>x0+.01&&xx<x1-.01&&yy>y0+.01&&yy<y1-.01&&difference(baseline,plain,p)>8000)date.push_back(p);
        }
        check(border.size()>100,"test has no nonblack film-border samples");
        check(date.size()>100,"test has no visible in-picture date samples");
        // Layer 2 acts on the developed print, including the burned-in date.
        q.adjustments=json(R"({"enabled":true,"exposure":1.5,"temperature":70,"tint":-40,"saturation":-50})");
        const auto graded=render(session.get(),q);
        size_t changed=0;for(size_t p:date)if(difference(baseline,graded,p)>100)++changed;
        check(changed>date.size()/2,"Post-Dev bypassed the physically developed date");
        q.adjustments=json(R"({"enabled":false})");q.film_strength=0;
        const auto zero=render(session.get(),q);
        changed=0;for(size_t p:date)if(difference(baseline,zero,p)>100)++changed;
        check(changed>date.size()/2,"zero film strength retained a separate date overlay");
        q.film_strength=1;
        set(session.get(),R"({"exposure_compensation_ev":2,"print_exposure":0.5,"m_filter_shift":0.1})");
        const auto exposed=render(session.get(),q);
        changed=0;for(size_t p:date)if(difference(baseline,exposed,p)>100)++changed;
        std::printf("date samples responding to scene exposure/print: %zu/%zu\n",changed,date.size());
        check(changed>date.size()/2,"date does not respond to the photographic/print stages");
        set(session.get(),R"({"date_imprint_size":1.8,"date_imprint_ev":1.5})");
        const auto resized=render(session.get(),q);
        check(resized.pixels!=exposed.pixels,"the date's own size and brightness stopped working");
        std::string e;
        check(view::suspend(session.get(),e),e);
        check(view::resume(session.get(),e),e);
        check(render(session.get(),q).pixels==resized.pixels,"physical print changed across suspension");
        spk_result legacy{};
        check(spk_render(session.get(),"full",&legacy)==SPK_OK,spk_last_error(engine.get()));
        spk_result_free(&legacy);
        check(render(session.get(),q).pixels==resized.pixels,"legacy render contaminated the physical print cache");
        // Include scene-dependent halation in the parity check: it must see the
        // imprint exposure, rather than only the photograph below an overlay.
        set(session.get(),R"({"halation_active":true})");
        const auto halo=render(session.get(),q);
        check(spk_render(session.get(),"full",&legacy)==SPK_OK,spk_last_error(engine.get()));
        int halo_error=0;
        for(uint32_t y=0;y<halo.height;++y)for(uint32_t x=0;x<halo.width;++x)for(size_t c=0;c<3;++c)
            halo_error=std::max(halo_error,std::abs(code(halo,size_t(y)*halo.width+x,c)-
                int(legacy.rgba16[(size_t(y)*legacy.row_stride_px+x)*4+c])));
        spk_result_free(&legacy);
        check(halo_error<=1,"date/edge halation differs from the physical pipeline");
        q.target_space="sRGB";
        const auto display=render(session.get(),q);q.export_intent=true;
        check(render(session.get(),q).pixels==display.pixels,"date/border preview and export use different physical prints");
        if(argc==3)for(const auto& item:std::vector<std::pair<const char*,const view::Result*>>{{"baseline",&baseline},{"grade",&graded},{"zero",&zero},{"exposure",&exposed},{"resized",&resized}}) {
            std::ofstream file(std::string(argv[2])+"-"+item.first+".rgba16",std::ios::binary);
            file.write(reinterpret_cast<const char*>(item.second->pixels.data()),item.second->pixels.size());
            std::printf("dump %s %ux%u\n",item.first,item.second->width,item.second->height);
        }
        std::puts("physical border/date exposure, controls and surface parity passed");return 0;
    }catch(const std::exception& e){std::fprintf(stderr,"decorations: %s\n",e.what());return 1;}
}
