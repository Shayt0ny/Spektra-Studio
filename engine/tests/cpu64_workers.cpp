// Cost-aware scheduling must cover independent work once, propagate failures,
// and remain usable afterwards. A long IIR line is not one cheap pixel.
#include "gpu/cpu64_workers.hpp"
#include <atomic>
#include <cstdlib>
#include <iostream>
#include <limits>
#include <stdexcept>
int main()try{
#ifdef _WIN32
    _putenv_s("SPEKTRAFILM_CPU_THREADS","8");
#else
    setenv("SPEKTRAFILM_CPU_THREADS","8",1);
#endif
    spk::gpu::cpu64::Workers workers;
    const auto check=[](bool okay,const char* text){if(!okay)throw std::runtime_error(text);};
    constexpr size_t lines=1536;
    std::vector<std::atomic<unsigned>> visits(lines);
    std::atomic<size_t> maximum{0};
    workers.run(lines,[&](size_t a,size_t b){
        size_t old=maximum;while(old<b-a&&!maximum.compare_exchange_weak(old,b-a)){}
        for(size_t i=a;i<b;i++)++visits[i];
    },900);
    for(const auto& v:visits)check(v==1,"work omitted or executed twice");
    if(workers.size()>1)check(maximum<lines,"long-line preview silently serialized");
    bool caught=false;
    try{workers.run(20000,[](size_t a,size_t){if(a==0)throw std::runtime_error("owned failure");});}
    catch(const std::runtime_error&){caught=true;}
    check(caught,"worker exception lost");
    std::atomic<size_t> total{0};
    workers.run(20000,[&](size_t a,size_t b){total+=b-a;});
    check(total==20000,"worker pool failed to recover");
    total=0;workers.run(3,[&](size_t a,size_t b){total+=b-a;},std::numeric_limits<size_t>::max());
    check(total==3,"cost hint overflowed");
    std::cout<<"PASS long-line coverage, failure propagation/recovery, bounded workers and overflow\n";
}catch(const std::exception& e){std::cerr<<e.what()<<'\n';return 1;}
