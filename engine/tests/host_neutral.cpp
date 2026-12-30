#include "white_balance.hpp"
#include "io/raw_calibration.hpp"
#include <algorithm>
#include <cmath>
#include <iostream>
#include <limits>
#include <memory>
#include <stdexcept>

void require(bool ok, const char* message) { if (!ok) throw std::runtime_error(message); }

static void dng_white_balance() {
    // raw.pixls.us #3662, MI 8 HDR+. A direct temperature iteration
    // oscillates between warm and cool here. Only the DNG tags are needed.
    const spk::io::WhiteBalanceCalibration mi8{
        {.6584, -.3131, -.1044, -.9956, 1.9269, .0401, .0562, -.2168, 1.132},
        {1.397, -.6584, -.2168, -.9956, 1.9269, .0401, .0401, -.1525, .7868},
        5500, 2850
    };
    const float shot[] = {1.f/.451847f, 1.f, 1.f/.715051f, 1.f};
    double kelvin = 0, offset = 0;
    require(spkhost::as_shot_temperature_tint(mi8, shot, kelvin, offset) &&
            std::abs(kelvin - 4144) < 1 && std::abs(offset + 24.8) < .1, "MI 8 dual-illuminant convergence");

    libraw_iparams_t id{};
    auto data = std::make_unique<libraw_colordata_t>();
    auto& color = *data;
    // open_file() supplies unity even if AnalogBalance is omitted.
    for (float& v : color.dng_levels.analogbalance) v = 1;
    auto& daylight = color.dng_color[0];
    auto& warm = color.dng_color[1];
    id.colors = 3;
    id.dng_version = 0x1040000;
    auto calibration = [&] { return spk::io::white_balance_calibration(id, color); };
    std::array<float, 4> gains{};
    std::string error;
    auto accepts = [&] { return spkhost::multipliers_for(calibration(), 4500, 0, gains, error); };
    require(!accepts(), "missing matrices must not create a generic camera profile");

    // The off-diagonal term makes AB * CC * CM distinguishable from CM * CC * AB.
    daylight.illuminant = LIBRAW_WBI_D65;
    warm.illuminant = LIBRAW_WBI_Ill_A;
    for (int i = 0; i < 3; ++i) {
        daylight.colormatrix[i][i] = warm.colormatrix[i][i] = 1;
        daylight.calibration[i][i] = 1;
    }
    daylight.colormatrix[0][0] = .5f;
    daylight.calibration[0][1] = .125f;
    color.dng_levels.analogbalance[0] = 2;
    warm.colormatrix[0][0] = .75f;
    warm.colormatrix[2][2] = .8f;
    const auto cal = calibration();
    require(cal.first[0] == 1 && cal.first[1] == .25 && cal.second[0] == 1.5, "DNG matrix composition");
    for (double t : {2500., 4100., 8500.}) {
        double x, y;
        spkhost::temperature_tint_to_xy(t, 12, x, y);
        const double w = std::clamp((1/t - 1/6500.) / (1/2850. - 1/6500.), 0., 1.);
        const double r = (1 + .5*w)*x/y + .25*(1-w);
        const double b = (1 - .2*w)*(1-x-y)/y;
        require(spkhost::multipliers_for(cal, t, 12, gains, error), "dual-illuminant balance");
        require(std::abs(gains[0]*r - 1) < 1e-6 && std::abs(gains[2]*b - 1) < 1e-6, "reciprocal Kelvin");
        double recovered = 0, tint = 0;
        require(spkhost::as_shot_temperature_tint(cal, gains.data(), recovered, tint), "DNG neutral inversion");
        require(std::abs(recovered/t - 1) < .002 && std::abs(tint - 12) < .15, "DNG WB round trip");
        std::swap(daylight, warm);
        std::array<float, 4> reversed{};
        require(spkhost::multipliers_for(calibration(), t, 12, reversed, error) && reversed == gains,
                "illuminants may appear in either order");
        std::swap(daylight, warm);
    }

    id.dng_version = 0;
    require(!accepts(), "DNG tags cannot calibrate other RAW files");
    id.dng_version = 0x1040000;
    id.colors = 4;
    require(!accepts(), "four-channel DNG rejected");
    id.colors = 3;
    daylight.colormatrix[0][0] = std::numeric_limits<float>::quiet_NaN();
    require(accepts() && calibration().first[0] == 1.5, "use other valid matrix");
    warm.colormatrix[2][2] = 0;
    require(!accepts(), "singular and non-finite matrices rejected");
    warm.colormatrix[2][2] = 1;
    color.dng_levels.analogbalance[0] = 0;
    require(!accepts(), "invalid analog balance rejected");
    color.dng_levels.analogbalance[0] = 2;
    for (int i = 0; i < 3; ++i) color.cam_xyz[i][i] = 1;
    require(calibration().first[0] == 1 && !calibration().second_kelvin, "native mapping takes precedence");
}

// Keep the positive sample fixed and change a single guard at a time.
// Otherwise a compliant shot neutral alone could make every guard appear to work.
static void xiaomi_white_balance() {
    libraw_iparams_t id{};
    id.colors = 3;
    id.filters = 0xb4b4b4b4;
    id.dng_version = 0x1040000;
    id.maker_index = LIBRAW_CAMERAMAKER_Xiaomi;
    auto data = std::make_unique<libraw_colordata_t>();
    auto& color = *data;
    auto& day = color.dng_color[0];
    auto& warm = color.dng_color[1];
    day.illuminant = LIBRAW_WBI_D65;
    warm.illuminant = LIBRAW_WBI_Ill_A;
    const int d65[] = {94,-16,-11,-35,142,18,-2,28,52};
    const int a[] = {142,-47,0,-47,158,61,-1,14,98};
    const int scale[] = {75,128,74};
    const int neutral[] = {540,1024,610};
    for (int r = 0; r < 3; ++r) {
        color.dng_levels.analogbalance[r] = 1;
        color.dng_levels.asshotneutral[r] = neutral[r]/1024.f;
        day.calibration[r][r] = scale[r]/128.f;
        warm.calibration[r][r] = 1;
        for (int c = 0; c < 3; ++c) {
            day.colormatrix[r][c] = d65[3*r+c]/128.f;
            warm.colormatrix[r][c] = a[3*r+c]/128.f;
        }
    }
    auto mapping = [&] { return spk::io::white_balance_calibration(id, color); };
    require(mapping().first[0] == day.colormatrix[0][0], "unnamed Xiaomi camera");
    auto keep_standard = [&](auto& field, auto value, const char* message) {
        const auto saved = field;
        field = value;
        const auto got = mapping();
        spk::io::WhiteBalanceCalibration expected;
        require(spk::io::detail::dng_matrix(color, 0, expected.first) &&
                spk::io::detail::dng_matrix(color, 1, expected.second), message);
        require(got.first == expected.first && got.second == expected.second, message);
        field = saved;
    };
    keep_standard(id.maker_index, LIBRAW_CAMERAMAKER_Nikon, "manufacturer");
    keep_standard(id.filters, 0, "linear DNG");
    keep_standard(color.OriginalRawFileName[0], 'a', "converted RAW");
    keep_standard(color.as_shot_wb_applied, 1, "baked white");
    keep_standard(color.cam_xyz[0][0], 1.f, "partial native matrix");
    keep_standard(color.dng_levels.asshotneutral[0], 0.f, "missing neutral");
    keep_standard(color.dng_levels.asshotneutral[0], std::numeric_limits<float>::quiet_NaN(), "invalid neutral");
    keep_standard(color.dng_levels.asshotneutral[0], 1.5f, "ambiguous light");
    keep_standard(color.dng_levels.analogbalance[0], 1.01f, "non-unit balance");
    keep_standard(day.calibration[0][0], .49f, "low red scale");
    keep_standard(day.calibration[0][0], .71f, "high red scale");
    keep_standard(day.calibration[1][1], .99f, "green scale");
    keep_standard(day.illuminant, 20, "different daylight");
    keep_standard(day.calibration[0][1], .01f, "cross-channel calibration");
    keep_standard(warm.calibration[1][1], .99f, "warm calibration");
    keep_standard(warm.illuminant, 23, "different illuminant");
    keep_standard(warm.colormatrix[2][2], .4f, "no blue reversal");
}

int main() {
    try {
        dng_white_balance();
        xiaomi_white_balance();
        spk::io::RawMetadata m;
        m.colour_channels = 3;
        // Non-identity calibration, non-neutral chosen WB. Independently build
        // source codes from a known illuminant; picking must recover that light.
        m.wb_calibration.first = {.72f,.18f,.10f, .15f,.80f,.05f, .05f,.15f,.80f};
        m.camera_to_output = {1.2f,-.1f,-.1f,0, -.08f,1.13f,-.05f,0, -.02f,-.12f,1.14f,0};
        for (bool headroom : {false,true}) for (double temperature : {2500.,4000.,6500.,10000.})
            for (double tint : {-35.,0.,40.}) {
                m.headroom_enabled = headroom;
                m.white_balance_exposure_restore = headroom ? 2.5 : 1.;
                m.post_scale_pre_mul = headroom ? std::array<float,4>{1.f,.4f,.6f,.4f} : std::array<float,4>{2.5f,1.f,1.5f,1.f};
                double x,y; spkhost::temperature_tint_to_xy(temperature,tint,x,y);
                const double xyz[3] = {x/y,1.,(1-x-y)/y};
                double camera[3]{};
                for(int r=0;r<3;++r)for(int c=0;c<3;++c)camera[r]+=.12*m.wb_calibration.first[r*3+c]*xyz[c]*m.post_scale_pre_mul[r];
                std::array<double,3> rgb{};
                for(int r=0;r<3;++r)for(int c=0;c<3;++c)rgb[r]+=m.camera_to_output[r*4+c]*camera[c]*m.white_balance_exposure_restore;
                double got_t=0,got_g=0;std::string error;
                require(spkhost::neutral_temperature_tint(m,rgb,got_t,got_g,error),error.c_str());
                require(std::abs(got_t-temperature)/temperature<.002 && std::abs(got_g-tint)<.15,"neutral illuminant recovery");
            }
        double t=123,g=456;std::string error;
        require(!spkhost::neutral_temperature_tint(m,{0,0,0},t,g,error)&&t==123&&g==456,"black rejected without output mutation");
        require(!spkhost::neutral_temperature_tint(m,{100,100,100},t,g,error),"clipping rejected");
        m.camera_to_output.fill(0);
        require(!spkhost::neutral_temperature_tint(m,{.2,.2,.2},t,g,error),"singular matrix rejected");
        std::cout<<"DNG calibration, 24 neutral picks across both RAW scales and invalid inputs passed\n";
        return 0;
    } catch(const std::exception& e) { std::cerr<<e.what()<<'\n';return 1; }
}
