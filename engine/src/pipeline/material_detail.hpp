// Optional output-level spatial studies. Never edits material response arrays.
#pragma once
#include "json.hpp"
#include <array>
#include <cmath>
#include <stdexcept>
#include <string>
namespace spk::view {
inline bool material_detail_stock(const std::string& id){
    return id=="research_double_x_5222"||id=="research_phoenix_200_gen1"||id=="research_ilford_ortho_plus_80"||id=="research_fujifilm_velvia_50"||id=="research_ilford_delta_3200";
}
struct MaterialResponse {std::array<double,3> weight,sigma_mm;};
inline const MaterialResponse* material_response(const std::string& id){
    // Coarse manufacturer MTF-chart fits, not new measurements. Signed PSFs
    // retain published mid-frequency enhancement. See spatial_response.json.
    static const MaterialResponse dx{{.48936359849355143,.7493236785292567,-.23868727702280815},
        {.0025190633145424383,.007468258498022343,.09328535988597597}};
    static const MaterialResponse velvia{{.36300065018887584,.950915166674629,-.31391581686350506},
        {.001712963600301668,.0062666884457001975,.04418001833813498}};
    return id=="research_double_x_5222"?&dx:id=="research_fujifilm_velvia_50"?&velvia:nullptr;
}
struct MaterialDetail {unsigned resolution=0;bool mtf=false;bool active()const{return resolution>0||mtf;}};
inline MaterialDetail prepare_material_detail(const std::string& stock,const Json& all){
    MaterialDetail out;if(!material_detail_stock(stock)||all.is_null())return out;
    if(!all.is_object())throw std::runtime_error("view: material detail must be an object");
    const auto& value=all.at(stock);if(value.is_null())return out;
    if(!value.is_object())throw std::runtime_error("view: invalid material detail");
    if(!value.at("mtf").is_null()&&!value.at("mtf").is_bool())throw std::runtime_error("view: material MTF must be a boolean");
    out.mtf=value.at("mtf").as_bool(false);
    if(out.mtf&&!material_response(stock))throw std::runtime_error("view: no manufacturer MTF curve for this material study");
    const auto& r=value.at("resolution");
    if(!r.is_null()){
        if(!r.is_number()||!std::isfinite(r.as_double())||r.as_double()!=std::floor(r.as_double())||
           (r.as_double()!=0&&(r.as_double()<256||r.as_double()>8192)))throw std::runtime_error("view: material resolution must be 0 or an integer 256..8192");
        out.resolution=unsigned(r.as_double());
    }return out;
}
}
