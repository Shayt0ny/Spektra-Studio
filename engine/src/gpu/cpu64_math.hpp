// Copyright (C) 2026 shayt0ny. GPL-3.0-or-later.
#pragma once
#include <algorithm>
#include <atomic>
#include <bit>
#include <cmath>
#include <cstdint>
#include <limits>
#include <stdexcept>
#include <string>
#include <type_traits>
#include <vector>

namespace spk::gpu::cpu64 {
using uint = uint32_t;
template<class T, int N> struct Vector {
    union { struct { T x,y,z,w; }; struct { T r,g,b,a; }; };
    Vector() : x(0),y(0),z(0),w(0) {}
    explicit Vector(T v) : x(v),y(v),z(v),w(v) {}
    Vector(T a,T b) : x(a),y(b),z(0),w(0) {}
    Vector(T a,T b,T c) : x(a),y(b),z(c),w(0) {}
    Vector(T a,T b,T c,T d) : x(a),y(b),z(c),w(d) {}
    template<class U> explicit Vector(const Vector<U,N>& v) : x(T(v.x)),y(T(v.y)),z(T(v.z)),w(T(v.w)) {}
    T& operator[](int i) { switch(i){case 0:return x;case 1:return y;case 2:return z;default:return w;} }
    T operator[](int i) const { switch(i){case 0:return x;case 1:return y;case 2:return z;default:return w;} }
    Vector rotate_left() const { return Vector(y,z,w,x); }
    Vector<T,2> pair_yz() const { return Vector<T,2>(y,z); }
    Vector swap_xy() const { return Vector(y,x); }
    Vector& operator+=(const Vector& b) { for(int i=0;i<N;i++)(*this)[i]+=b[i]; return *this; }
    Vector& operator-=(const Vector& b) { for(int i=0;i<N;i++)(*this)[i]-=b[i]; return *this; }
    Vector& operator*=(const Vector& b) { for(int i=0;i<N;i++)(*this)[i]*=b[i]; return *this; }
    Vector& operator/=(const Vector& b) { for(int i=0;i<N;i++)(*this)[i]/=b[i]; return *this; }
    Vector& operator*=(T b) { return *this *= Vector(b); }
    Vector& operator/=(T b) { return *this /= Vector(b); }
    Vector& operator+=(T b) { return *this += Vector(b); }
    Vector& operator-=(T b) { return *this -= Vector(b); }
};
using vec2=Vector<double,2>; using vec3=Vector<double,3>; using vec4=Vector<double,4>;
using uvec2=Vector<uint,2>; using uvec3=Vector<uint,3>; using uvec4=Vector<uint,4>;
using ivec2=Vector<int,2>; using ivec3=Vector<int,3>; using ivec4=Vector<int,4>;
using bvec3=Vector<bool,3>;
#define CPU64_BINARY(OP) \
template<class T,int N> Vector<T,N> operator OP(Vector<T,N> a,const Vector<T,N>& b){for(int i=0;i<N;i++)a[i]=a[i] OP b[i];return a;} \
template<class T,int N,class U> requires std::is_arithmetic_v<U> Vector<T,N> operator OP(Vector<T,N> a,U b){return a OP Vector<T,N>(T(b));} \
template<class T,int N,class U> requires std::is_arithmetic_v<U> Vector<T,N> operator OP(U a,Vector<T,N> b){return Vector<T,N>(T(a)) OP b;}
CPU64_BINARY(+) CPU64_BINARY(-) CPU64_BINARY(*) CPU64_BINARY(/)
#undef CPU64_BINARY
template<class T,int N> Vector<T,N> operator-(Vector<T,N> a){for(int i=0;i<N;i++)a[i]=-a[i];return a;}
template<class A,class B> auto min(A a,B b){return std::min(std::common_type_t<A,B>(a),std::common_type_t<A,B>(b));}
template<class A,class B> auto max(A a,B b){return std::max(std::common_type_t<A,B>(a),std::common_type_t<A,B>(b));}
template<class T,int N> Vector<T,N> min(Vector<T,N> a,Vector<T,N> b){for(int i=0;i<N;i++)a[i]=min(a[i],b[i]);return a;}
template<class T,int N> Vector<T,N> max(Vector<T,N> a,Vector<T,N> b){for(int i=0;i<N;i++)a[i]=max(a[i],b[i]);return a;}
template<class T,int N,class U> requires std::is_arithmetic_v<U> Vector<T,N> min(Vector<T,N> a,U b){return min(a,Vector<T,N>(T(b)));}
template<class T,int N,class U> requires std::is_arithmetic_v<U> Vector<T,N> max(Vector<T,N> a,U b){return max(a,Vector<T,N>(T(b)));}
template<class A,class B,class C> auto clamp(A a,B b,C c){return min(max(a,b),c);}
template<class T,int N,class U> Vector<T,N> clamp(Vector<T,N> a,U b,U c){return min(max(a,Vector<T,N>(T(b))),Vector<T,N>(T(c)));}
template<class T,int N> Vector<T,N> clamp(Vector<T,N> a,Vector<T,N> b,Vector<T,N> c){return min(max(a,b),c);}
#define CPU64_UNARY(NAME) \
using std::NAME; \
template<class T,int N> Vector<T,N> NAME(Vector<T,N> a){for(int i=0;i<N;i++)a[i]=std::NAME(a[i]);return a;}
CPU64_UNARY(abs) CPU64_UNARY(floor) CPU64_UNARY(ceil) CPU64_UNARY(round)
CPU64_UNARY(sqrt) CPU64_UNARY(exp) CPU64_UNARY(exp2) CPU64_UNARY(log) CPU64_UNARY(log2)
CPU64_UNARY(sin) CPU64_UNARY(cos) CPU64_UNARY(tan)
#undef CPU64_UNARY
inline double inversesqrt(double x) { return 1.0/std::sqrt(x); }
inline double roundEven(double x) { return std::nearbyint(x); }
using std::pow; using std::fma; using std::isnan; using std::isinf; using std::acos;
template<class T,int N> Vector<T,N> pow(Vector<T,N> a,Vector<T,N> b){for(int i=0;i<N;i++)a[i]=std::pow(a[i],b[i]);return a;}
inline double fract(double a){return a-std::floor(a);}
template<class T,int N> Vector<T,N> fract(Vector<T,N> a){return a-floor(a);}
template<class A,class B,class T> auto mix(A a,B b,T t){return a*(1-t)+b*t;}
inline double mod(double a,double b){return a-b*std::floor(a/b);}
inline double sign(double a){return (a>0)-(a<0);}
template<class T,int N> Vector<T,N> sign(Vector<T,N> a){for(int i=0;i<N;i++)a[i]=sign(a[i]);return a;}
inline double atan(double a,double b){return std::atan2(a,b);}
inline double atan(double a){return std::atan(a);}
inline double smoothstep(double a,double b,double x){x=clamp((x-a)/(b-a),0.,1.);return x*x*(3-2*x);}
inline double step(double a,double x){return x<a?0.:1.;}
template<class T,int N> T dot(Vector<T,N> a,Vector<T,N> b){T s=0;for(int i=0;i<N;i++)s+=a[i]*b[i];return s;}
template<class T,int N> T length(Vector<T,N> a){return std::sqrt(dot(a,a));}
inline bvec3 lessThanEqual(vec3 a,vec3 b){return bvec3(a.x<=b.x,a.y<=b.y,a.z<=b.z);}
inline bvec3 greaterThanEqual(vec3 a,vec3 b){return bvec3(a.x>=b.x,a.y>=b.y,a.z>=b.z);}
inline bvec3 lessThan(vec3 a,vec3 b){return bvec3(a.x<b.x,a.y<b.y,a.z<b.z);}
inline bvec3 greaterThan(vec3 a,vec3 b){return bvec3(a.x>b.x,a.y>b.y,a.z>b.z);}
inline bool any(bvec3 a){return a.x||a.y||a.z;}
inline Vector<bool,2> lessThan(vec2 a,vec2 b){return Vector<bool,2>(a.x<b.x,a.y<b.y);}
inline Vector<bool,2> greaterThan(vec2 a,vec2 b){return Vector<bool,2>(a.x>b.x,a.y>b.y);}
inline bool any(Vector<bool,2> a){return a.x||a.y;}
inline double uintBitsToFloat(uint v){return double(std::bit_cast<float>(v));}
inline uint floatBitsToUint(double v){return std::bit_cast<uint>(float(v));}
inline void umulExtended(uint a,uint b,uint& hi,uint& lo){const uint64_t v=uint64_t(a)*b;hi=uint(v>>32);lo=uint(v);}
inline uint atomicAdd(uint& a,uint b){return std::atomic_ref<uint>(a).fetch_add(b,std::memory_order_relaxed);}
inline vec2 spk_split_product(double a,double b){const double p=a*b;return vec2(p,std::fma(a,b,-p));}
struct KernelInfo { size_t bindings; std::vector<bool> real,written; };
} // namespace spk::gpu::cpu64
