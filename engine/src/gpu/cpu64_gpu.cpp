// Copyright (C) 2026 shayt0ny. GPL-3.0-or-later.
// Native CPU binary64 executor. Buffer sizes/offsets retain the public float32
// ABI's units; floating buffers carry double storage internally until an
// explicit file/display packing boundary. Integer buffers stay exact uint32.
#include "gpu.hpp"
#include "cpu64_math.hpp"
#include "cpu64_workers.hpp"
#include "../core/cam16.hpp"
#include <cstdlib>
#include <cstring>
#include <memory>
#include <mutex>
#include <new>
#include <unordered_map>
#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#endif

namespace spk::gpu::cpu64 {
#include "cpu64_kernels.hpp"

static bool memory_fits(size_t bytes){
#ifdef _WIN32
    MEMORYSTATUSEX status{};status.dwLength=sizeof(status);
    constexpr uint64_t reserve=uint64_t(256)<<20;
    if(GlobalMemoryStatusEx(&status))return bytes<=status.ullAvailPageFile&&status.ullAvailPageFile-bytes>=reserve;
#endif
    return true;
}
static void require_memory(size_t bytes){if(!memory_fits(bytes))throw std::bad_alloc();}

struct Storage {
    size_t logical=0;
    int refs=1;
    bool persistent=false;
    std::vector<uint32_t> words;
    std::vector<double> real;
    size_t resident() const { return words.capacity()*4+real.capacity()*8; }
};

// The GPU's hand-expanded CAM16 inverse contains constants rounded for f32.
// Use the existing host reference at f64 instead of widening those literals.
static void cam16(const std::vector<void*>& p,size_t first,size_t count,bool stats_enabled){
    auto* in=static_cast<double*>(p[0]);auto* mx=static_cast<double*>(p[1]);auto* mr=static_cast<double*>(p[2]);
    auto* table=static_cast<double*>(p[3]);auto* k=static_cast<double*>(p[4]);auto* m=static_cast<uint*>(p[5]);auto* out=static_cast<double*>(p[6]);
    Cam16Setup st;st.F_L=k[0];st.N_bb=k[1];st.N_cb=k[2];st.n=k[3];st.z=k[4];st.A_w=k[5];st.c=k[6];st.N_c=k[7];
    for(int c=0;c<3;c++)st.D_rgb[c]=k[19+c];
    const auto to_xyz=Mat3::from_row_major(mx),to_rgb=Mat3::from_row_major(mr);
    const int nl=int(m[1]),nh=int(m[2]);
    for(size_t i=first;i<std::min(count,size_t(m[0]));i++){
        double xyz[3],jab[3];to_xyz.apply(in+3*i,xyz);xyz_to_cam16ucs(st,xyz,jab);
        const double hue=std::atan2(jab[2],jab[1]),chroma=std::hypot(jab[1],jab[2]);
        if(m[3])jab[0]=reinhard_knee(jab[0]/k[18],k[15],k[16],k[17])*k[18];
        const double li=(std::clamp(jab[0],k[8],k[9])-k[8])/(k[9]-k[8])*(nl-1);
        const int l0=std::clamp(int(std::floor(li)),0,nl-2);const double lf=li-l0;
        const double hi=(hue-k[10])/k[11],hf=hi-std::floor(hi);const int h0=((int(std::floor(hi))%nh)+nh)%nh,h1=(h0+1)%nh;
        const double maximum=(1-lf)*((1-hf)*table[l0*nh+h0]+hf*table[l0*nh+h1])+lf*((1-hf)*table[(l0+1)*nh+h0]+hf*table[(l0+1)*nh+h1]);
        const double safe=std::max(maximum,1e-9),distance=chroma/safe;
        if(stats_enabled){auto* stats=static_cast<uint*>(p[7]);if(distance>k[12])atomicAdd(stats[0],1);if(distance>1)atomicAdd(stats[1],1);}
        const double mapped=reinhard_knee(distance,k[12],k[13],k[14])*safe;
        jab[1]=mapped*std::cos(hue);jab[2]=mapped*std::sin(hue);cam16ucs_to_xyz(st,jab,xyz);to_rgb.apply(xyz,out+3*i);
    }
}

// The GPU represents a double recurrence with paired float words. CPU uses
// the original scalar double recurrence directly, rather than double-double.
static void iir(const std::vector<void*>& p,size_t first,size_t last){
    auto* in=static_cast<double*>(p[0]);auto* cf=static_cast<double*>(p[1]);auto* active=static_cast<uint*>(p[2]);
    auto* acc=static_cast<double*>(p[3]);auto* weight=static_cast<double*>(p[4]);auto* meta=static_cast<uint*>(p[5]);auto* out=static_cast<double*>(p[6]);
    const size_t h=meta[0],w=meta[1],axis=meta[3],lines=(axis?w:h)*3;
    // axis 0 runs a column (w columns), axis 1 runs a row (h rows).
    const size_t threads=(axis?h:w)*3,length=axis?w:h,stride=axis?3:w*3;
    (void)lines;
    for(size_t t=first;t<std::min(last,threads);t++){
        const size_t ch=t%3,line=t/3,base=axis?line*w*3+ch:line*3+ch;
        if(!active[ch]){for(size_t j=0;j<length;j++){const size_t at=base+j*stride;out[at]=meta[2]==1?acc[at]+weight[ch]*in[at]:(meta[2]==2?weight[ch]*in[at]:in[at]);}continue;}
        const double B=cf[8*ch]+cf[8*ch+1],B1=cf[8*ch+2]+cf[8*ch+3],B2=cf[8*ch+4]+cf[8*ch+5],B3=cf[8*ch+6]+cf[8*ch+7];
        double s1=in[base],s2=s1,s3=s1;
        for(size_t j=0;j<length;j++){const size_t at=base+j*stride;const double v=B*in[at]+B1*s1+B2*s2+B3*s3;out[at]=v;s3=s2;s2=s1;s1=v;}
        s1=out[base+(length-1)*stride];s2=s1;s3=s1;
        for(size_t j=length;j-->0;){const size_t at=base+j*stride;const double v=B*out[at]+B1*s1+B2*s2+B3*s3;out[at]=meta[2]==1?acc[at]+weight[ch]*v:(meta[2]==2?weight[ch]*v:v);s3=s2;s2=s1;s1=v;}
    }
}

class Cpu final : public Gpu {
    Workers workers_;
    std::function<bool()> cancelled_;
    void checkpoint(){if(cancelled_&&cancelled_())throw std::runtime_error("render cancelled");}
    mutable std::recursive_mutex mutex_;
    std::vector<Storage*> buffers_;
    PoolAudit audit_;
    size_t peak_=0;
    uint64_t observation_serial_=0;
    std::unordered_map<uint64_t,MemoryObservation> observations_;
    static Storage* storage(Buffer* b){return reinterpret_cast<Storage*>(b);}
    static Buffer* handle(Storage* b){return reinterpret_cast<Buffer*>(b);}
    template<class Allocate> void allocate_storage(size_t extra,Allocate&& allocate){
        // Reclaim unused planes for every real allocation, including widening
        // an ABI upload. The Windows/process allocator can reject a request
        // even while global commit remains available (for example a job cap).
        if(!extra){allocate();return;}
        if(!memory_fits(extra))trim_pool(0);
        try {require_memory(extra);allocate();}
        catch(const std::bad_alloc&){if(!trim_pool(0))throw;require_memory(extra);allocate();}
    }
    void peak(){
        size_t live=0,resident=0,requested=0;
        for(auto* b:buffers_){resident+=b->resident();if(!b->persistent&&b->refs){live+=b->resident();requested+=b->logical;}}
        peak_=std::max(peak_,live);
        for(auto& [id,o]:observations_){(void)id;if(live>o.live_peak)o.requested_at_live_peak=requested;
            o.live_peak=std::max(o.live_peak,live);o.resident_peak=std::max(o.resident_peak,resident);o.requested_live_peak=std::max(o.requested_live_peak,requested);}
    }
    BufferRef make(size_t bytes,bool persistent,std::string& error){
        if(bytes%4){error="CPU buffer size must be four-byte aligned";return {};}
        if(bytes>std::numeric_limits<size_t>::max()/2){error="CPU binary64 buffer size overflows";return {};}
        std::lock_guard lock(mutex_);
        try {
            Storage* b=nullptr;
            if(!persistent)for(auto* candidate:buffers_)
                if(!candidate->persistent&&!candidate->refs&&candidate->logical==bytes){b=candidate;break;}
            // Scratch images start as logical zeroes. Materialize the type
            // requested by their first reader/writer, rather than allocating
            // a full float32 zero image just to replace it with doubles.
            if(b){b->refs=1;b->real.clear();b->words.clear();if(b->real.capacity())std::vector<uint32_t>().swap(b->words);++audit_.reuses;}
            else {auto p=std::make_unique<Storage>();p->logical=bytes;p->persistent=persistent;b=p.get();buffers_.push_back(b);p.release();if(persistent)++audit_.persistent_allocations;else ++audit_.allocations;}
            peak();return BufferRef(this,handle(b));
        }catch(const std::bad_alloc&){error="not enough memory for CPU rendering; reduce preview size or close other images";return {};}
    }
    double* real(Storage* b){
        if(b->real.empty()&&b->logical){
            if(b->words.empty())std::vector<uint32_t>().swap(b->words);
            const size_t count=b->logical/4;
            allocate_storage(count>b->real.capacity()?(count-b->real.capacity())*8:0,[&]{b->real.resize(count);});
            if(!b->words.empty())for(size_t i=0;i<count;++i)b->real[i]=std::bit_cast<float>(b->words[i]);
            // A numeric plane has one resident representation. Recreate ABI
            // words only for an explicit packed/float32 read, never per node.
            std::vector<uint32_t>().swap(b->words);
        }
        return b->real.data();
    }
    uint* words(Storage* b){
        if(b->real.empty())std::vector<double>().swap(b->real);
        if(b->words.empty()&&b->logical){
            const size_t count=b->logical/4;
            allocate_storage(count>b->words.capacity()?(count-b->words.capacity())*4:0,[&]{b->words.resize(count);});
        }
        if(!b->real.empty()){
            for(size_t i=0;i<b->words.size();++i)b->words[i]=std::bit_cast<uint>(float(b->real[i]));
        }
        return b->words.data();
    }
    BufferRef upload_impl(const void* data,size_t bytes,bool persistent,std::string& error){
        auto b=make(bytes,persistent,error);if(b&&bytes){try{std::lock_guard lock(mutex_);std::memcpy(words(storage(b.get())),data,bytes);peak();}catch(const std::bad_alloc&){error="not enough memory for CPU upload";return {};}}return b;
    }
    BufferRef upload_double(const double* data,size_t n,bool persistent,std::string& error){
        if(n>std::numeric_limits<size_t>::max()/4){error="CPU upload overflows";return {};}
        auto b=make(n*4,persistent,error);if(b){try{std::lock_guard lock(mutex_);auto* s=storage(b.get());std::vector<uint32_t>().swap(s->words);allocate_storage(n>s->real.capacity()?(n-s->real.capacity())*8:0,[&]{s->real.assign(data,data+n);});peak();}catch(const std::bad_alloc&){error="not enough memory for CPU constants";return {};}}return b;
    }
public:
    ~Cpu()override{for(auto* b:buffers_)delete b;}
    std::string device_name()const override{return "Native CPU (FP64)";}
    bool is_cpu()const override{return true;}
    const char* working_precision()const override{return "float64";}
    void set_cancelled(std::function<bool()> cancelled)override{std::lock_guard lock(mutex_);cancelled_=std::move(cancelled);}
    void parallel_for_cpu(size_t count,const std::function<void(size_t,size_t)>& work)override{
        std::lock_guard lock(mutex_);workers_.run(count,[&](size_t a,size_t b){checkpoint();work(a,b);});
    }
    bool check_math_mode(std::string& detail)override{
        volatile double a=1.,b=0x1p-40;const double sum=a+b;
        if(sum==1.||sizeof(double)!=8||!std::numeric_limits<double>::is_iec559){detail="CPU binary64 arithmetic failed";return false;}
        detail="native CPU binary64; no fast math; explicit fma only";return true;
    }
    void begin_frame()override{std::lock_guard lock(mutex_);peak_=0;peak();}
    void end_frame()override{}
    BufferRef alloc(size_t n,std::string& e)override{return make(n,false,e);}
    BufferRef alloc_zeroed(size_t n,std::string& e)override{return make(n,false,e);}
    BufferRef alloc_persistent(size_t n,std::string& e)override{return make(n,true,e);}
    BufferRef alloc_file_backed(size_t n,std::string& e)override{return alloc_persistent(n,e);}
    BufferRef upload(const void* d,size_t n,std::string& e)override{return upload_impl(d,n,false,e);}
    BufferRef upload_persistent(const void* d,size_t n,std::string& e)override{return upload_impl(d,n,true,e);}
    BufferRef upload_file_backed(const void* d,size_t n,std::string& e)override{return upload_persistent(d,n,e);}
    BufferRef upload_f32(const double* d,size_t n,std::string& e)override{return upload_double(d,n,false,e);}
    BufferRef upload_persistent_f32(const double* d,size_t n,std::string& e)override{return upload_double(d,n,true,e);}
    BufferRef upload_u32(const uint* d,size_t n,std::string& e)override{return upload(d,n*4,e);}
    BufferRef upload_persistent_u32(const uint* d,size_t n,std::string& e)override{return upload_persistent(d,n*4,e);}
    BufferRef borrow(void*,size_t,std::string& e)override{e="native CPU cannot borrow a GPU buffer";return {};}
    void retain(Buffer* p)override{if(p){std::lock_guard lock(mutex_);++storage(p)->refs;}}
    void release(Buffer* p)override{
        if(!p)return;std::lock_guard lock(mutex_);auto* b=storage(p);
        if(b->refs<=0){++audit_.over_releases;return;}
        if(!--b->refs&&b->persistent){buffers_.erase(std::find(buffers_.begin(),buffers_.end(),b));delete b;}
    }
    bool try_promote_persistent(Buffer* p,size_t n)override{
        std::lock_guard lock(mutex_);auto* b=storage(p);if(!b||b->persistent||b->refs!=1||b->logical!=n)return false;b->persistent=true;return true;
    }
    void* contents(Buffer* p)override{if(!p)return nullptr;std::lock_guard lock(mutex_);return words(storage(p));}
    size_t size_bytes(Buffer* p)const override{return p?storage(p)->logical:0;}
    bool storage_is_f64(Buffer* p)const override{return p&&!storage(p)->real.empty();}
    size_t storage_bytes(Buffer* p)const override{return p?storage(p)->logical*(storage_is_f64(p)?2:1):0;}
    bool read_storage(Buffer* p,size_t offset,void* out,size_t n,std::string& e)override{
        std::lock_guard lock(mutex_);if(!p||offset>storage_bytes(p)||n>storage_bytes(p)-offset){e="CPU storage read exceeds range";return false;}
        auto* b=storage(p);const void* data=storage_is_f64(p)?static_cast<void*>(b->real.data()):b->words.empty()?nullptr:static_cast<void*>(b->words.data());
        if(n){if(data)std::memcpy(out,static_cast<const char*>(data)+offset,n);else std::memset(out,0,n);}return true;
    }
    BufferRef alloc_storage(size_t logical,bool wide,std::string& e)override{
        auto out=alloc_persistent(logical,e);if(out&&wide){try{real(storage(out.get()));}catch(const std::bad_alloc&){e="not enough memory to restore CPU image";return {};}}return out;
    }
    bool write_storage(Buffer* p,size_t offset,const void* data,size_t n,std::string& e)override{
        std::lock_guard lock(mutex_);if(!p||offset>storage_bytes(p)||n>storage_bytes(p)-offset){e="CPU storage write exceeds range";return false;}
        auto* b=storage(p);void* dst=nullptr;
        try{dst=storage_is_f64(p)?static_cast<void*>(b->real.data()):static_cast<void*>(words(b));}
        catch(const std::bad_alloc&){e="not enough memory to restore CPU image";return false;}
        if(n)std::memcpy(static_cast<char*>(dst)+offset,data,n);return true;
    }
    bool read(Buffer* p,size_t offset,void* out,size_t bytes,std::string& e)override{
        if(!validate_read(p,offset,out,bytes,e))return false;std::lock_guard lock(mutex_);
        auto* b=storage(p);if(!b->real.empty()){
            for(size_t i=0;i<bytes/4;i++){float value=float(b->real[offset/4+i]);std::memcpy(static_cast<char*>(out)+4*i,&value,4);}
        }else if(bytes){if(b->words.empty())std::memset(out,0,bytes);else std::memcpy(out,reinterpret_cast<char*>(b->words.data())+offset,bytes);}
        return true;
    }
    bool read_f64(Buffer* p,size_t n,double* out,std::string& e)override{
        return read_f64_range(p,0,n,out,e);
    }
    bool read_f64_range(Buffer* p,size_t offset,size_t n,double* out,std::string& e)override{
        if(!validate_read(p,offset*4,out,n*4,e))return false;std::lock_guard lock(mutex_);
        try{auto* data=real(storage(p))+offset;std::copy(data,data+n,out);peak();return true;}
        catch(const std::bad_alloc&){e="not enough memory for CPU image read";return false;}
    }
    bool copy(Buffer* dst,size_t doff,Buffer* src,size_t soff,size_t n,std::string& e)override{
        if(!validate_copy(dst,doff,src,soff,n,e))return false;
        if(!n||(dst==src&&doff==soff))return true;std::lock_guard lock(mutex_);
        auto* d=storage(dst);auto* s=storage(src);
        try{if(!s->real.empty())std::copy_n(real(s)+soff/4,n/4,real(d)+doff/4);
        else if(!d->real.empty()){
            for(size_t i=0;i<n/4;i++)d->real[doff/4+i]=s->words.empty()?0:std::bit_cast<float>(s->words[soff/4+i]);
        }else if(s->words.empty()){if(!d->words.empty())std::memset(reinterpret_cast<char*>(d->words.data())+doff,0,n);}
        else std::memcpy(reinterpret_cast<char*>(words(d))+doff,reinterpret_cast<char*>(s->words.data())+soff,n);}
        catch(const std::bad_alloc&){e="not enough memory for CPU image copy";return false;}
        peak();return true;
    }
    bool dispatch(const char* name,const std::vector<Arg>& args,size_t n,std::string& error)override{
        if(!n)return true;std::lock_guard lock(mutex_);
        try{
            checkpoint();
            // A workgroup reduction is the sole cooperative kernel. Perform
            // the same strided partition without pretending barriers are serial.
            const bool reduce=std::strcmp(name,"spk_reduce_max")==0;
            static const KernelInfo reduction{3,{true,false,true},{false,false,true}};
            const KernelInfo* info=reduce?&reduction:kernel_info(name);
            if(!info){error=std::string("native CPU kernel is unavailable: ")+name;return false;}
            if(args.size()!=info->bindings){error=std::string(name)+": wrong CPU argument count";return false;}
            std::vector<std::vector<double>> inline_real(args.size());
            std::vector<void*> pointers(args.size());
            for(size_t i=0;i<args.size();++i){
                if(args[i].buffer){auto* b=storage(args[i].buffer);
                    if(info->real[i])pointers[i]=real(b);
                    else pointers[i]=words(b);
                }else if(args[i].bytes&&args[i].size){
                    if(info->written[i]){error="CPU kernel cannot write an inline argument";return false;}
                    if(info->real[i]){const float* f=static_cast<const float*>(args[i].bytes);inline_real[i].assign(f,f+args[i].size/4);pointers[i]=inline_real[i].data();}
                    else pointers[i]=const_cast<void*>(args[i].bytes);
                }else{error=std::string(name)+": empty CPU argument";return false;}
            }
            if(reduce){
                const auto* input=static_cast<const double*>(pointers[0]);const size_t count=*static_cast<const uint*>(pointers[1]);auto* out=static_cast<double*>(pointers[2]);
                const size_t groups=(n+255)/256;
                for(size_t g=0;g<groups;g++){double value=-std::numeric_limits<double>::infinity();for(size_t base=g*256;base<count;base+=groups*256)for(size_t j=base;j<std::min(base+256,count);j++)value=std::max(value,input[j]);out[g]=value;}
            }else if(std::strcmp(name,"spk_cam16ucs_compress")==0||std::strcmp(name,"spk_view_cam16")==0)
                workers_.run(n,[&](size_t first,size_t last){checkpoint();cam16(pointers,first,last,args.size()==8);});
            else if(std::strcmp(name,"spk_iir_df_acc")==0){
                const auto* meta=static_cast<const uint*>(pointers[5]);
                workers_.run(n,[&](size_t first,size_t last){checkpoint();iir(pointers,first,last);},meta[3]?meta[1]:meta[0]);
            }
            else workers_.run(n,[&](size_t first,size_t last){checkpoint();execute(name,pointers,first,last);});
            // Proof kernels may read float pixels and write packed float bits
            // into the same buffer. Release the input only after execution.
            for(size_t i=0;i<args.size();i++)if(args[i].buffer&&!info->real[i]&&info->written[i])
                std::vector<double>().swap(storage(args[i].buffer)->real);
            peak();return true;
        }catch(const std::bad_alloc&){error="not enough memory for CPU rendering";return false;}
         catch(const std::exception& e){error=std::string("CPU rendering: ")+e.what();return false;}
    }
    bool flush(std::string&)override{return true;}
    void* texture(Buffer* p,uint32_t w,uint32_t h,uint32_t stride,std::string& e)override{
        const size_t n=size_t(stride)*h*8;if(!p||!w||!h||stride<w||size_bytes(p)!=n){e="invalid CPU result buffer";return nullptr;}
        auto* out=std::malloc(n);if(!out){e="not enough memory for CPU output";return nullptr;}if(!read(p,0,out,n,e)){std::free(out);return nullptr;}return out;
    }
    void release_texture(void* p)override{std::free(p);}
    uint32_t texture_row_alignment_px()const override{return 1;}
    uint32_t max_texture_dimension_2d()const override{return 65535;}
    uint64_t begin_memory_observation()override{std::lock_guard lock(mutex_);const auto token=++observation_serial_;observations_.emplace(token,MemoryObservation{});peak();return token;}
    MemoryObservation end_memory_observation(uint64_t token)override{std::lock_guard lock(mutex_);const auto it=observations_.find(token);if(it==observations_.end())return {};const auto result=it->second;observations_.erase(it);return result;}
    PoolStats pool_stats()const override{
        std::lock_guard lock(mutex_);PoolStats s;s.audit=audit_;s.frame_high_water_bytes=peak_;
        for(auto* b:buffers_){const size_t n=b->resident();if(b->persistent){s.persistent_bytes+=n;++s.persistent_buffers;}else{s.total_bytes+=n;++s.buffers;if(b->refs){s.live_bytes+=n;++s.live_buffers;}else{s.free_bytes+=n;++s.free_buffers;}}}return s;
    }
    size_t trim_pool(size_t keep)override{
        std::lock_guard lock(mutex_);size_t total=0,freed=0;for(auto* b:buffers_)if(!b->persistent)total+=b->resident();
        for(auto it=buffers_.begin();it!=buffers_.end()&&total>keep;){auto* b=*it;if(!b->persistent&&!b->refs){const size_t n=b->resident();freed+=n;total-=n;delete b;it=buffers_.erase(it);}else ++it;}return freed;
    }
    bool take_critical_pressure()override{return false;}
};
} // namespace spk::gpu::cpu64

namespace spk::gpu {
Gpu* Gpu::create_cpu64(std::string& error){try{return new cpu64::Cpu;}catch(const std::exception& e){error=e.what();return nullptr;}}
}
