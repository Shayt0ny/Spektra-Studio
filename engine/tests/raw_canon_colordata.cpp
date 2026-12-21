// Copyright (C) 2026 shayt0ny. SPDX-License-Identifier: GPL-3.0-or-later
#define LIBRAW_LIBRARY_BUILD
#include <libraw/libraw.h>
#include <libraw/libraw_datastream.h>
#include <memory>
#include <vector>
#include <iostream>
#include <cmath>

class CanonData : public LibRaw {
public:
    void read(const std::vector<unsigned char>& bytes) {
        LibRaw_buffer_datastream stream(bytes.data(), bytes.size());
        libraw_internal_data.internal_data.input = &stream;
        libraw_internal_data.unpacker_data.order = 0x4949;
        parseCanonMakernotes(0x4001, 3, 3778, 0);
        libraw_internal_data.internal_data.input = nullptr;
    }
};

int main() {
    // Same record length, different layout. Use unequal channels and poisoned
    // old offsets so this catches a guessed common black level as well.
    unsigned failures = 0;
    for (unsigned version : {48u, 66u}) {
        std::vector<unsigned char> bytes(3778 * 2);
        auto put = [&](unsigned at, unsigned value) { bytes[at*2]=value&255; bytes[at*2+1]=value>>8; };
        put(0,version);
        for(unsigned c=0;c<4;++c) {
            put(0x69+c,1024+100*c);
            put(0x69+0x213+c,20+c);
            put(0x69+0x227+c,2048+10*c);
        }
        put(0x69+0x217,100);put(0x69+0x218,149);
        put(0x69+0x22b,15000);put(0x69+0x22c,15300);
        // Distinct daylight/shade/.../flash values, including both greens.
        // Version 66 moves the table and removes the extra flash padding.
        const unsigned preset = version == 66 ? 0x006e : 0x0069+0x0064;
        const unsigned wb[] = {LIBRAW_WBI_Daylight, LIBRAW_WBI_Shade, LIBRAW_WBI_Cloudy,
                               LIBRAW_WBI_Tungsten, LIBRAW_WBI_FL_W, LIBRAW_WBI_Flash};
        for (unsigned p=0;p<6;++p) for (unsigned c=0;c<4;++c)
            put(preset + 5*p + (p==5 && version==48 ? 5 : 0) + c, 1800+100*p+10*c);
        const unsigned cct = 0x0069 + (version == 66 ? 0x00d7 : 0x00c3);
        for (unsigned i=0;i<15;++i) {
            put(cct+4*i,77+i);put(cct+4*i+1,1300+20*i);
            put(cct+4*i+2,1700+30*i);put(cct+4*i+3,2500+250*i);
        }
        auto raw=std::make_unique<CanonData>();raw->read(bytes);
        const auto& canon=raw->imgdata.makernotes.canon;
        const unsigned map[4]={0,1,3,2};
        for(unsigned c=0;c<4;++c) {
            if(canon.ChannelBlackLevel[map[c]] != (version==66?2048+10*c:20+c)) return 1;
            if(raw->imgdata.color.cam_mul[map[c]] != 1024+100*c) return 2;
            if(raw->imgdata.color.linear_max[c] != (version==66?15300:149)) return 3;
        }
        if(canon.ColorDataVer != (version==66?12:11)) return 4;
        for (unsigned p=0;p<6;++p) for (unsigned c=0;c<4;++c)
            if (raw->imgdata.color.WB_Coeffs[wb[p]][map[c]] != 1800+100*p+10*c) {
                std::cerr << "ColorData " << version << " WB preset " << p << " channel " << c << " used the wrong layout\n";
                ++failures;
            }
        for (unsigned i=0;i<15;++i) {
            const auto& values=raw->imgdata.color.WBCT_Coeffs[i];
            if (values[0] != 2500+250*i || std::abs(values[1]-1024.f/(1300+20*i))>1e-6f ||
                values[2] != 1 || std::abs(values[3]-1024.f/(1700+30*i))>1e-6f || values[4] != 1) {
                std::cerr << "ColorData " << version << " WBCT row " << i << " used the wrong layout\n";
                ++failures;
            }
        }
    }
#if defined(SPEKTRALAB_TEST_CANDIDATE_RAW)
    // The candidate's pre-existing version-65 branch receives an already
    // identified subversion. Keep its shorter flash padding and CCT layout.
    {
        std::vector<unsigned char> bytes(3778*2);
        auto put=[&](unsigned at,unsigned value){bytes[at*2]=value&255;bytes[at*2+1]=value>>8;};
        put(0,65);
        for(unsigned c=0;c<4;++c){put(0x69+0x227+c,4096+10*c);put(0x6e + c,2100+20*c);}
        put(0x69+0x22b,14000);put(0x69+0x22c,14500);
        for(unsigned i=0;i<15;++i){put(0x140+4*i+1,1400+i);put(0x140+4*i+2,1600+i);put(0x140+4*i+3,3000+100*i);}
        auto raw=std::make_unique<CanonData>();raw->imgdata.makernotes.canon.ColorDataSubVer=65;
        raw->read(bytes);
        const unsigned map[4]={0,1,3,2};
        for(unsigned c=0;c<4;++c)
            if(raw->imgdata.makernotes.canon.ChannelBlackLevel[map[c]]!=4096+10*c ||
               raw->imgdata.color.WB_Coeffs[LIBRAW_WBI_Daylight][map[c]]!=2100+20*c ||
               raw->imgdata.color.linear_max[c]!=14500)return 6;
        if(raw->imgdata.makernotes.canon.ColorDataVer!=12 ||
           raw->imgdata.makernotes.canon.ColorDataSubVer!=65 ||
           raw->imgdata.color.WBCT_Coeffs[14][0]!=4400)return 7;
    }
#endif
    if (failures) return 5;
    std::cout<<"Canon ColorData 66 levels/as-shot WB/preset WB/WBCT and legacy 48 layout passed\n";
}
