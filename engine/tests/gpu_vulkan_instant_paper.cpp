// Independent physical-size, clipping and colour/coverage gates. Material
// response is tested separately: a white paper must not be graded as a photo.
#include "pipeline/view_process.hpp"
#include "pipeline/instant_paper.hpp"
#include <cstdio>
#include <memory>
#include <stdexcept>
#include <cmath>
using namespace spk;
namespace {
void check(bool ok,const std::string& why){if(!ok)throw std::runtime_error(why);}
Json json(const std::string& text){Json v;std::string e;check(Json::parse(text,v,e),e);return v;}
int code(const view::Result& r,unsigned x,unsigned y,unsigned c=0){size_t p=(size_t(y)*r.width+x)*8+c*2;return r.pixels[p]|int(r.pixels[p+1])<<8;}
Json notes(const char* color,bool image=false){return json(std::string("{\"enabled\":false,\"instantNotes\":{\"mini\":{\"allowImage\":")+(image?"true":"false")+",\"strokes\":[{\"color\":\""+color+"\",\"tip\":\"paint\",\"width\":2,\"points\":[[10,77,1],[44,77,1]]},{\"color\":\"black\",\"tip\":\"chisel\",\"width\":2,\"points\":[[10,20,1],[44,20,1]]}]}}}");}
}
int main(int argc,char**argv){try{
 check(argc==2,"resources required");std::string e;std::unique_ptr<gpu::Gpu> gpu(gpu::Gpu::create_vulkan(std::string(argv[1])+"/vulkan",e));check(bool(gpu),e);
 std::vector<uint16_t> px(230*310*4,32768);for(size_t i=3;i<px.size();i+=4)px[i]=65535;
 Image src;src.w=230;src.h=310;src.c=2;src.buf=gpu->upload(px.data(),px.size()*2,e);check(src.valid(),e);
 auto transform=json("{\"source_color_space\":\"ProPhoto RGB\",\"target_color_space\":\"ProPhoto RGB\"}");
 view::Request q;q.rgba16=true;q.target_space="ProPhoto RGB";q.instant_stock="research_instax_mini";q.adjustments=json("{\"enabled\":false}");
 q.instant_palette={.35f,.2f,.04f,.35f,.35f,.35f,.002f,.002f,.002f};
 view::Result clean,black,gold,silver,r;
 auto render=[&](view::Result& out){check(view::process(gpu.get(),src,q,transform,nullptr,0,out,e),e);};
 // A horizontal signal identifies the selected source region independently of
 // paper colour, so a centre-only renderer cannot pass this gate.
 for(unsigned y=0;y<310;++y)for(unsigned x=0;x<230;++x)for(unsigned c=0;c<3;++c)px[(y*230+x)*4+c]=uint16_t(8000+x*200);
 src.buf=gpu->upload(px.data(),px.size()*2,e);
 q.adjustments=json("{\"enabled\":false,\"instantFraming\":{\"mini\":{\"x\":0.25,\"y\":0.5,\"zoom\":2}}}");render(clean);
 q.adjustments=json("{\"enabled\":false,\"instantFraming\":{\"mini\":{\"x\":0.75,\"y\":0.5,\"zoom\":2}}}");render(r);
 check(code(r,135,180)-code(clean,135,180)>20000,"instant framing ignored selected image region");
 q.adjustments=json("{\"enabled\":false,\"instantFraming\":{\"mini\":{\"turns\":1}}}");render(r);
 check(code(r,r.width/2,unsigned(r.height*55./86))-code(r,r.width/2,unsigned(r.height*20./86))>20000,"instant rotation did not map selected photo");
 q.adjustments=json("{\"instantFraming\":{\"mini\":{\"zoom\":0}}}");
 check(!view::process(gpu.get(),src,q,transform,nullptr,0,r,e),"invalid framing accepted");
 for(size_t i=0;i<px.size();++i)px[i]=i%4==3?65535:32768;src.buf=gpu->upload(px.data(),px.size()*2,e);
 q.adjustments=json("{\"enabled\":false}");
 render(clean);check(clean.width==270&&clean.height==430,"mini physical dimensions wrong");
 check(code(clean,10,10)>62000&&code(clean,10,10)<65000&&code(clean,135,390)>62000,"paper white is not a clean reflection surface");
 int low=65535,high=0;for(unsigned y=8;y<28;++y)for(unsigned x=8;x<16;++x){low=std::min(low,code(clean,x,y));high=std::max(high,code(clean,x,y));}
 check(high-low>30&&high-low<1500,"paper relief missing or exaggerated");
 render(r);check(r.pixels==clean.pixels,"paper relief is nondeterministic");
 check(std::abs(code(clean,135,40)-32768)<=1&&code(clean,135,30)>62000,"mini window top placement wrong");
 q.adjustments=notes("black");render(black);check(code(black,135,385)<10000,"black handwriting missing");
 check(code(black,135,100)==code(clean,135,100),"margin-only ink leaked into photo");
 render(r);check(r.pixels==black.pixels,"ink is not deterministic");
 q.export_intent=true;render(r);check(r.pixels==black.pixels,"export changed the authored ink");
 q.adjustments=notes("gold");render(gold);q.adjustments=notes("silver");render(silver);
 check(code(gold,135,385,0)>code(gold,135,385,2)+5000,"gold is not chromatic");
 check(std::abs(code(silver,135,385,0)-code(silver,135,385,2))<2,"silver invented a colour cast");
 check(silver.pixels!=gold.pixels&&silver.pixels!=black.pixels,"ink palette entries alias");
 q.adjustments=notes("black",true);render(r);check(code(r,135,100)<15000,"image signing cannot reach photo");
 q.adjustments=json("{\"exposure\":1}");render(r);check(code(r,10,10)==code(clean,10,10)&&code(r,135,100)>40000,"photo grade changed white frame or failed to affect photo");
 q.instant_stock="research_polaroid_600_legacy";q.adjustments=json("{\"enabled\":false}");render(r);
 check(r.width==258&&r.height==313,"legacy600 physical dimensions wrong");
 q.instant_stock.clear();render(r);check(r.width==230&&r.height==310&&code(r,10,10)==32768,"ordinary photo path changed");
 q.instant_stock="research_instax_mini";
 q.adjustments=json("{\"instantNotes\":{\"mini\":{\"strokes\":[{\"color\":\"black\",\"tip\":\"paint\",\"width\":2,\"points\":[[999,77,1]]}]}}}");
 check(!view::process(gpu.get(),src,q,transform,nullptr,0,r,e),"malformed ink accepted");
 // Border removal is an image-window crop, with the same selected pixels and
 // authored data, not the photo-only editing bypass.
 q.adjustments=json("{\"enabled\":false,\"instantOutput\":{\"mini\":{\"border\":false}}}");render(r);
 check(r.width==230&&r.height==310&&code(r,115,155)==32768,"borderless image window changed tone/dimensions");
 q.adjustments=notes("black");q.adjustments.set("instantOutput",json("{\"mini\":{\"border\":false}}"));render(r);
 check(code(r,115,65)==32768,"hidden margin ink moved into image");
 // A 1 lp/mm linear-light sinusoid measures the *rendered* response against
 // the source-sheet MTF (~.81), independently of the implementation's PSF.
 src.w=src.h=640;px.assign(size_t(src.w)*src.h*4,65535);
 auto encode=[](double v){return v<1./512?v*16:std::pow(v,1/1.8);};
 auto decode=[](double v){return v<.03125?v/16:std::pow(v,1.8);};
 constexpr double pi=3.14159265358979323846;
 for(unsigned y=0;y<src.h;++y)for(unsigned x=0;x<src.w;++x)for(unsigned c=0;c<3;++c)
  px[(size_t(y)*src.w+x)*4+c]=uint16_t(std::lround(encode(.2+.1*std::sin(2*pi*(x+.5)/src.w*79.375))*65535));
 src.buf=gpu->upload(px.data(),px.size()*2,e);q.instant_stock="research_polaroid_600_legacy";
 q.adjustments=json("{\"enabled\":false,\"instantOutput\":{\"polaroid600\":{\"border\":false}}}");render(clean);
 q.adjustments=json("{\"enabled\":false,\"instantOutput\":{\"polaroid600\":{\"border\":false,\"mtf\":true}}}");render(r);
 auto amplitude=[&](const view::Result& image){double sine=0,cosine=0;size_t count=0;
  for(unsigned x=40;x+40<image.width;++x){const double phase=2*pi*(x+.5)/image.width*79.375,v=decode(code(image,x,image.height/2)/65535.)-.2;
   sine+=v*std::sin(phase);cosine+=v*std::cos(phase);++count;}
  return 2*std::hypot(sine,cosine)/count;};
 const double mtf=amplitude(r)/amplitude(clean);std::printf("T-600 rendered MTF at 1 lp/mm: %.5f (sheet ~.810)\n",mtf);
 check(std::abs(mtf-.810)<.03,"rendered T-600 MTF does not follow manufacturer chart");
 // Hand-picked checkerboard aliases badly under point sampling. Area-integral
 // detail reduction must attenuate it while preserving linear mean light.
 q.instant_stock="research_instax_mini";src.w=920;src.h=1240;px.assign(size_t(src.w)*src.h*4,65535);
 for(unsigned y=0;y<src.h;++y)for(unsigned x=0;x<src.w;++x)for(unsigned c=0;c<3;++c)px[(size_t(y)*src.w+x)*4+c]=uint16_t(std::lround(encode((x+y)%2?.4:.1)*65535));
 src.buf=gpu->upload(px.data(),px.size()*2,e);
 q.adjustments=json("{\"enabled\":false,\"instantOutput\":{\"mini\":{\"border\":false,\"resolution\":256}}}");render(r);
 check(r.width==920&&r.height==1240,"detail cap resized the final file");
 double mean=0,min=1,max=0;size_t count=0;
 for(unsigned y=40;y+40<r.height;y+=7)for(unsigned x=40;x+40<r.width;x+=7){const double v=decode(code(r,x,y)/65535.);mean+=v;min=std::min(min,v);max=std::max(max,v);++count;}
 check(std::abs(mean/count-.25)<.002&&max-min<.04,"detail cap aliases or changes linear mean light");
 // Added film studies use negative-plane millimetres, never the instant-card
 // dimensions. Their published MTF includes mid-band enhancement above unity.
 q.instant_stock.clear();src.w=640;src.h=480;px.assign(size_t(src.w)*src.h*4,65535);
 for(unsigned y=0;y<src.h;++y)for(unsigned x=0;x<src.w;++x)for(unsigned c=0;c<3;++c)
  px[(size_t(y)*src.w+x)*4+c]=uint16_t(std::lround(encode(.2+.04*std::sin(2*pi*10*(x+.5)*.004))*65535));
 src.buf=gpu->upload(px.data(),px.size()*2,e);q.material_mm_per_pixel=.004;
 auto filmAmplitude=[&](const view::Result& image){double sine=0,cosine=0;size_t count=0;
  for(unsigned x=70;x+70<image.width;++x){double phase=2*pi*10*(x+.5)*.004,v=decode(code(image,x,image.height/2)/65535.)-.2;
   sine+=v*std::sin(phase);cosine+=v*std::cos(phase);++count;}
  return 2*std::hypot(sine,cosine)/count;};
 for(auto study:{std::pair<const char*,double>{"research_double_x_5222",1.14},{"research_fujifilm_velvia_50",1.23}}){
  q.material_stock=study.first;q.adjustments=json("{\"enabled\":false}");render(clean);
  q.adjustments=json(std::string("{\"enabled\":false,\"materialDetail\":{\"")+study.first+"\":{\"mtf\":true}}}");render(r);
  const double response=filmAmplitude(r)/filmAmplitude(clean);std::printf("%s rendered MTF at 10 cycles/mm %.5f\n",study.first,response);
  check(std::abs(response-study.second)<.065,"film-plane response lost measured enhancement or used wrong physical scale");
  check(r.width==src.w&&r.height==src.h,"material response resized output");
 }
 q.material_stock="research_phoenix_200_gen1";q.adjustments=json("{\"materialDetail\":{\"research_phoenix_200_gen1\":{\"mtf\":true}}}");
 check(!view::process(gpu.get(),src,q,transform,nullptr,0,r,e),"film without MTF invented a manufacturer response");
 q.material_stock.clear();
 // DC colour is independent of spatial detail. Non-neutral channel values
 // expose channel mixing or transfer-function errors that a grey patch hides.
 // Use the public physical window sizes as the sampling oracle and exercise
 // real downsampling (640 px input, 256 px detail limit), not a no-op limit.
 {
  Image colour_source;colour_source.w=colour_source.h=640;colour_source.c=2;
  std::vector<uint16_t> colour_pixels(size_t(colour_source.w)*colour_source.h*4,65535);
  std::array<std::vector<int>,2> first_paper;
  unsigned patch_index=0;
  for(const auto& rgb:{std::array<uint16_t,3>{6000,23000,51000},std::array<uint16_t,3>{50000,12000,8000}}){
   for(size_t i=0;i<colour_pixels.size();i+=4)for(unsigned c=0;c<3;++c)colour_pixels[i+c]=rgb[c];
   colour_source.buf=gpu->upload(colour_pixels.data(),colour_pixels.size()*2,e);check(colour_source.valid(),e);
   unsigned stock_index=0;
   for(bool polar:{false,true}){
    view::Request colour_request=q;colour_request.material_stock.clear();
    colour_request.instant_stock=polar?"research_polaroid_600_legacy":"research_instax_mini";
    colour_request.adjustments=json("{\"enabled\":false}");
    const std::string key=polar?"polaroid600":"mini";
    const double pw=polar?88.9:54.,ph=polar?107.95:86.,ix=polar?4.7625:4.,iy=polar?4.7625:7.;
    const double iw=polar?79.375:46.,ih=polar?79.375:62.;
    auto render_colour=[&](view::Result& out){check(view::process(gpu.get(),colour_source,colour_request,transform,nullptr,0,out,e),e);};
    auto at=[&](const view::Result& image,double mm_x,double mm_y,unsigned c){return code(image,
      std::min(image.width-1,unsigned(mm_x/pw*image.width)),std::min(image.height-1,unsigned(mm_y/ph*image.height)),c);};
    const std::array<std::array<double,2>,4> margins={{{1.,1.},{pw/2.,2.},{1.,ph-4.},{pw-1.,ph-3.}}};
    view::Result base_colour,limited_colour;render_colour(base_colour);
    auto paper_codes=[&](const view::Result& image){std::vector<int> values;
      for(const auto& point:margins)for(unsigned c=0;c<3;++c)values.push_back(at(image,point[0],point[1],c));return values;};
    if(patch_index==0)first_paper[stock_index]=paper_codes(base_colour);
    else check(paper_codes(base_colour)==first_paper[stock_index],"instant paper picked up the source colour cast");
    auto check_colour=[&](const view::Result& image){
      check(image.width==base_colour.width&&image.height==base_colour.height,"constant-colour detail changed final paper dimensions");
      int maximum_error=0;
      for(double u:{.2,.5,.8})for(double v:{.2,.5,.8})for(unsigned c=0;c<3;++c)
       maximum_error=std::max(maximum_error,std::abs(at(image,ix+u*iw,iy+v*ih,c)-int(rgb[c])));
      std::printf("%s constant RGB %u/%u/%u maximum error %d /65535\n",colour_request.instant_stock.c_str(),unsigned(rgb[0]),unsigned(rgb[1]),unsigned(rgb[2]),maximum_error);
      // Eight 16-bit codes (~0.012% full scale) cover float transfer/blur
      // round-off while remaining far below any visible colour shift.
      check(maximum_error<=8,"instant spatial detail introduced a constant-colour channel bias");
      check(paper_codes(image)==paper_codes(base_colour),"instant detail settings changed the paper border colour");
    };
    check_colour(base_colour);
    for(const auto& mode:polar?std::vector<std::pair<bool,unsigned>>{{false,256},{true,0},{true,256}}
                              :std::vector<std::pair<bool,unsigned>>{{false,256}}){
      colour_request.adjustments=json(std::string("{\"enabled\":false,\"instantOutput\":{\"")+key+"\":{\"border\":true,\"mtf\":"+(mode.first?"true":"false")+",\"resolution\":"+std::to_string(mode.second)+"}}}");
      render_colour(limited_colour);check_colour(limited_colour);
    }
    colour_request.adjustments=json("{\"exposure\":0.7,\"saturation\":-20,\"temperature\":12,\"tint\":-8}");
    render_colour(limited_colour);
    check(paper_codes(limited_colour)==paper_codes(base_colour),"photo tone adjustments tinted the physical paper border");
    int grade_change=0;for(unsigned c=0;c<3;++c)grade_change=std::max(grade_change,std::abs(at(limited_colour,ix+iw/2,iy+ih/2,c)-int(rgb[c])));
    check(grade_change>1000,"paper colour-isolation test did not actually grade the photograph");
    ++stock_index;
   }
   ++patch_index;
  }
 }
 // The Vulkan dispatcher folds large 1D launches across workgroup rows. A
 // tiny source and readback exercise the tail without a huge CPU fixture.
 {
  const float pixel[]={.4f,.4f,.4f},empty[]={0,0,0,0};
  const float config[]={54,86,0,0,54,86,0,0,1,1,0,.5f,.5f,1,0,0,0,0,0,0};
  const uint32_t meta[]={1,1,4096,4097,1,1};const size_t count=size_t(meta[2])*meta[3];
  auto input=gpu->upload(pixel,sizeof(pixel),e),ink=gpu->upload(empty,sizeof(empty),e),out=gpu->alloc_zeroed(count*12,e);
  check(input&&ink&&out,e);using gpu::Arg;
  check(gpu->dispatch("spk_view_instant_paper",{Arg::buf(input),Arg::inline_bytes(config,20),Arg::inline_bytes(meta,6),Arg::buf(ink),Arg::buf(out)},count,e)&&gpu->flush(e),e);
  float tail[3]{};check(gpu->read(out.get(),(count-1)*12,tail,sizeof(tail),e),e);
  check(std::abs(tail[0]-.4f)<1e-6,"large instant output left its final workgroup row unwritten");
 }
 std::puts("ok instant physical sizes, white frame, scope, three inks, deterministic preview/export, ordinary path and validation");return 0;
}catch(const std::exception& e){std::fprintf(stderr,"instant paper: %s\n",e.what());return 1;}}
