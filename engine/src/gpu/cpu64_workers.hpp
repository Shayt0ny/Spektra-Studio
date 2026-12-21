// Copyright (C) 2026 shayt0ny. GPL-3.0-or-later.
// Persistent bounded workers: no thread storm on every slider preview.
#pragma once
#include <algorithm>
#include <atomic>
#include <condition_variable>
#include <cstdlib>
#include <exception>
#include <functional>
#include <mutex>
#include <thread>
#include <vector>
namespace spk::gpu::cpu64 {
class Workers {
    std::mutex mutex_;
    std::condition_variable work_,finished_;
    std::vector<std::thread> threads_;
    std::function<void(size_t,size_t)> job_;
    std::atomic<size_t> next_{0};
    size_t count_=0,remaining_=0,grain_=2048;
    uint64_t generation_=0;
    bool stop_=false;
    std::exception_ptr failure_;
    void consume(){
        try{for(;;){const size_t first=next_.fetch_add(grain_,std::memory_order_relaxed);if(first>=count_)break;job_(first,std::min(first+grain_,count_));}}
        catch(...){std::lock_guard lock(mutex_);if(!failure_)failure_=std::current_exception();}
    }
public:
    Workers(){
        const unsigned hw=std::thread::hardware_concurrency();
        // One resident plane per stage, not per worker: CPU parallelism does
        // not multiply full-frame allocations. Leave two logical CPUs free,
        // and bound large workstations rather than capping all PCs at eight.
        const unsigned total=std::min(32u,hw>4?hw-2:std::max(1u,hw));
        unsigned n=total-1;
        if(const char* requested=std::getenv("SPEKTRAFILM_CPU_THREADS")){
            char* end=nullptr;const unsigned long threads=std::strtoul(requested,&end,10);
            if(end&&!*end&&threads>=1&&threads<=32)n=unsigned(threads-1);
        }
        try{for(unsigned i=0;i<n;i++)threads_.emplace_back([this]{
            uint64_t seen=0;
            for(;;){
                {std::unique_lock lock(mutex_);work_.wait(lock,[&]{return stop_||seen!=generation_;});if(stop_)return;seen=generation_;}
                consume();
                {std::lock_guard lock(mutex_);if(!--remaining_)finished_.notify_one();}
            }
        });}catch(const std::system_error&){/* The successfully created workers remain usable. */}
    }
    ~Workers(){
        {std::lock_guard lock(mutex_);stop_=true;}work_.notify_all();for(auto& t:threads_)t.join();
    }
    size_t size() const { return threads_.size()+1; }
    void run(size_t n,const std::function<void(size_t,size_t)>& fn,size_t work_per_item=1){
        // An IIR invocation owns a complete row/channel. A preview can have
        // only 2400 invocations but millions of recurrence steps; counting
        // rows as pixels silently serialized it. The recurrence itself stays
        // intact: partition independent lines, never pieces of one line.
        work_per_item=std::max(size_t(1),work_per_item);
        if(threads_.empty()||n<2||n<1+8191/work_per_item){fn(0,n);return;}
        const size_t target=std::max(size_t(1),2048/work_per_item);
        const size_t balanced=std::max(size_t(1),(n+size()*4-1)/(size()*4));
        // Keep a few complete RGB lines together to avoid neighboring
        // channels/columns contending for the same cache line.
        const size_t grain=work_per_item>1?std::max(size_t(24),std::min(target,balanced)):std::min(target,balanced);
        {std::lock_guard lock(mutex_);job_=fn;count_=n;grain_=grain;next_=0;failure_=nullptr;remaining_=threads_.size();++generation_;}
        work_.notify_all();consume();
        std::unique_lock lock(mutex_);finished_.wait(lock,[&]{return !remaining_;});job_={};
        if(failure_)std::rethrow_exception(failure_);
    }
};
}
