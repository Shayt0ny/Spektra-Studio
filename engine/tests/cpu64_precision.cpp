// Binary64 must survive upload, arithmetic, cache copies and a diagnostic read.
#include "gpu/gpu.hpp"
#include <cmath>
#include <atomic>
#include <cstdlib>
#include <iostream>
#include <memory>
#include <stdexcept>
int main()try{
    using namespace spk::gpu;
    std::string error;std::unique_ptr<Gpu> cpu(Gpu::create_cpu64(error));
    auto check=[&](bool condition,const char* why){if(!condition)throw std::runtime_error(std::string(why)+": "+error);};
    check(bool(cpu),"create");check(cpu->is_cpu(),"CPU identity");check(std::string(cpu->working_precision())=="float64","precision identity");check(cpu->check_math_mode(error),"math mode");
    check(!cpu->alloc(std::numeric_limits<size_t>::max()-3,error),"oversized request must fail before allocation");
    const double eps=0x1p-40,source[3]={1+eps,2+eps,3+eps},scale[3]={2,2,2},offset[3]={-2,-4,-6};
    auto in=cpu->upload_persistent_f32(source,3,error),gain=cpu->upload_f32(scale,3,error),bias=cpu->upload_f32(offset,3,error),out=cpu->alloc(12,error);
    double window[2];check(cpu->read_f64_range(in.get(),1,2,window,error),"double window read");check(window[0]==source[1]&&window[1]==source[2],"tiled read narrowed doubles");
    const uint32_t n=3;
    check(cpu->dispatch("spk_affine3",{Arg::buf(in),Arg::buf(gain),Arg::buf(bias),Arg::inline_bytes(&n,1),Arg::buf(out)},3,error),"affine");
    double got[3];check(cpu->read_f64(out.get(),3,got,error),"double read");for(double v:got)check(v==2*eps,"binary64 residual lost");
    auto cache=cpu->alloc_persistent(12,error);check(cpu->copy(cache.get(),0,out.get(),0,12,error),"cache copy");
    check(cpu->read_f64(cache.get(),3,got,error),"cache double read");for(double v:got)check(v==2*eps,"cache rounded to float32");
    check(cpu->copy(cache.get(),0,in.get(),0,12,error),"residency setup");
    std::vector<uint8_t> snapshot(cpu->storage_bytes(cache.get()));
    check(cpu->read_storage(cache.get(),0,snapshot.data(),snapshot.size(),error),"residency write");
    auto restored=cpu->alloc_storage(12,cpu->storage_is_f64(cache.get()),error);
    check(cpu->write_storage(restored.get(),0,snapshot.data(),snapshot.size(),error),"residency read");
    check(cpu->read_f64(restored.get(),3,got,error),"residency double read");for(int i=0;i<3;i++)check(got[i]==source[i],"residency rounded f64");
    const double codes[]={.12,.34,.56};auto alias=cpu->upload_f32(codes,3,error),stats=cpu->alloc_zeroed(12,error);
    const uint32_t pack[]={1,4,16,0,0};
    check(cpu->dispatch("spk_view_pack",{Arg::buf(alias),Arg::inline_bytes(pack,5),Arg::buf(alias),Arg::buf(stats)},1,error),"in-place proof pack");
    check(cpu->read_f64(alias.get(),3,got,error),"proof read");
    for(int i=0;i<3;i++)check(got[i]==double(float(std::floor(codes[i]*65535+.5)/65535)),"in-place floating/packed alias lost its source");
    // A mixed partial copy must preserve untouched double values.
    check(cpu->copy(cache.get(),0,in.get(),0,12,error),"partial copy setup");
    float zero=0;auto raw=cpu->upload(&zero,4,error);check(cpu->copy(cache.get(),4,raw.get(),0,4,error),"partial copy");
    check(cpu->read_f64(cache.get(),3,got,error),"partial double read");check(got[0]==source[0]&&got[1]==0&&got[2]==source[2],"partial copy corrupted precision");
    check(!cpu->dispatch("missing_kernel",{},1,error),"unknown kernel must fail");
    out.reset();auto reused=cpu->alloc_zeroed(12,error);check(cpu->read_f64(reused.get(),3,got,error),"reused read");for(double v:got)check(v==0,"reused buffer has stale doubles");
    // A full-resolution double temporary must not retain an unused float32
    // image when it returns to the pool and is used by the next stage.
    {
        error.clear();
        std::unique_ptr<Gpu> memory(Gpu::create_cpu64(error));
        constexpr size_t bytes=12*1024*1024;
        auto plane=memory->alloc(bytes,error);check(bool(plane),"large temporary");
        double value=1;
        check(memory->read_f64_range(plane.get(),0,1,&value,error),"materialize large double plane");
        check(value==0,"large plane initialization");
        plane.reset();plane=memory->alloc_zeroed(bytes,error);
        check(bool(plane),"reuse large temporary");
        check(memory->pool_stats().total_bytes<=bytes*2,"reused double plane retained a redundant float32 image");
        uint32_t zeros[3]={1,1,1};
        check(memory->read_storage(plane.get(),0,zeros,sizeof(zeros),error),"read implicit zero storage");
        for(auto value:zeros)check(value==0,"residency exposed stale pooled storage");
        check(memory->read_f64_range(plane.get(),0,1,&value,error)&&value==0,"large reused plane initialization");
        check(memory->pool_stats().total_bytes<=bytes*2,"numeric plane stores more than one double image");
        auto integers=memory->alloc_zeroed(bytes,error);check(bool(integers),"implicit integer plane");
        const uint32_t marker=123456789;
        check(memory->write_storage(integers.get(),4,&marker,4,error),"write lazy integer storage");
        check(memory->read(integers.get(),0,zeros,sizeof(zeros),error),"read lazy integer storage");
        check(zeros[0]==0&&zeros[1]==marker&&zeros[2]==0,"lazy integer write lost zero initialization");
    }
    {
        constexpr uint32_t count=65536;std::vector<double> ones(count,1.0);
        auto input=cpu->upload_f32(ones.data(),count,error),output=cpu->alloc(count*4,error);
        std::atomic<unsigned> checkpoints{0};cpu->set_cancelled([&]{return checkpoints.fetch_add(1)>=4;});
        check(!cpu->dispatch("spk_affine3",{Arg::buf(input),Arg::buf(gain),Arg::buf(bias),Arg::inline_bytes(&count,1),Arg::buf(output)},count,error),"cancelled CPU node ran to completion");
        cpu->set_cancelled({});error.clear();
        check(cpu->dispatch("spk_affine3",{Arg::buf(input),Arg::buf(gain),Arg::buf(bias),Arg::inline_bytes(&count,1),Arg::buf(output)},count,error),"CPU node did not recover after cancellation");
    }
    std::cout<<"PASS native binary64 upload/arithmetic/cache/partial copy/reuse/cancellation\n";
}catch(const std::exception& e){std::cerr<<"FAIL "<<e.what()<<'\n';return 1;}
