#pragma once
// The portable creative LUT has a display-sRGB input contract. It is a view
// adjustment, never a film/paper profile or a replacement physical print LUT.
#include "core/json.hpp"
#include <array>
#include <cmath>
#include <stdexcept>
#include <vector>

namespace spk::view {
struct CreativeLut {
    std::vector<double> table;
    std::array<double,7> config{}; // amount, domain minima, domain maxima
    uint32_t size=0, dimensions=0;
    bool identity=false;
    bool active()const{return size&&config[0]>0&&!identity;}
};
inline CreativeLut prepare_creative_lut(const Json& value){
    CreativeLut out;if(value.is_null())return out;
    const auto fail=[](){throw std::runtime_error("view: invalid creative LUT (display sRGB, 1D 2..4096 or 3D 2..33)");};
    if(!value.is_object()||!value.at("version").is_number()||value.at("version").as_double()!=1||value.at("inputSpace").as_string()!="srgb")fail();
    const auto name=value.at("name").as_string(),kind=value.at("kind").as_string();
    if(name.empty()||name.size()>480||(kind!="1d"&&kind!="3d"))fail();
    const double size=value.at("size").as_double();
    if(!value.at("size").is_number()||!std::isfinite(size)||std::floor(size)!=size||size<2||size>(kind=="3d"?33:4096))fail();
    out.size=uint32_t(size);out.dimensions=kind=="3d"?3:1;
    const auto amount=value.at("amount").as_double();if(!value.at("amount").is_number()||!std::isfinite(amount)||amount<0||amount>100)fail();
    out.config[0]=amount/100.;
    out.identity=true;
    for(unsigned endpoint=0;endpoint<2;endpoint++){
        const auto& a=value.at(endpoint?"domainMax":"domainMin");if(!a.is_array()||a.items().size()!=3)fail();
        for(unsigned c=0;c<3;c++){
            const auto& v=a.items()[c];const double x=v.as_double();if(!v.is_number()||!std::isfinite(x)||std::abs(x)>65536)fail();
            out.config[1+endpoint*3+c]=x;out.identity&=x==double(endpoint);
        }
    }
    for(unsigned c=0;c<3;c++){
        const double lo=value.at("domainMin").items()[c].as_double(),hi=value.at("domainMax").items()[c].as_double();
        if(hi-lo<1e-9||!(float(hi)>float(lo)))fail();
    }
    const auto& table=value.at("table");const size_t n=3*(out.dimensions==3?size_t(out.size)*out.size*out.size:out.size);
    if(!table.is_array()||table.items().size()!=n)fail();
    out.table.reserve(n);
    for(size_t i=0;i<n;i++){
        const auto& v=table.items()[i];const double x=v.as_double();if(!v.is_number()||!std::isfinite(x)||std::abs(x)>16)fail();
        out.table.push_back(x);
        const size_t channel=i%3,row=i/3,coordinate=out.dimensions==1?row:channel==0?row%out.size:channel==1?(row/out.size)%out.size:row/(out.size*out.size);
        out.identity&=std::abs(x-double(coordinate)/(out.size-1))<=1e-8;
    }
    return out;
}
}
