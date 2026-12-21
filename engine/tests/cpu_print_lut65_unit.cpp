#include "pipeline/cpu_print_lut65.hpp"
#include <iostream>
#include <limits>
#include <stdexcept>
int main()try{
    spk::CpuPrintLut65 lut;double output[3],input[3]={0,0,0};
    auto need=[](bool okay){if(!okay)throw std::runtime_error("65-cubic lookup invariant failed");};
    need(!lut.lookup(input,output));
    lut.lo={-1,0,2};lut.hi={1,3,6};
    constexpr unsigned n=spk::CpuPrintLut65::side;lut.table.resize(size_t(n)*n*n*3);
    for(unsigned a=0;a<n;a++)for(unsigned b=0;b<n;b++)for(unsigned c=0;c<n;c++)for(unsigned channel=0;channel<3;channel++)
        lut.table[(((size_t(a)*n+b)*n+c)*3)+channel]=float(.1+(.2*a+.3*b+.4*c)/(n-1)+channel*.05);
    for(double x:{0.,.0001,.17,.5,.9999,1.})for(double y:{0.,.31,1.})for(double z:{0.,.73,1.}){
        const double values[3]={x,y,z};for(unsigned c=0;c<3;c++)input[c]=lut.lo[c]+(lut.hi[c]-lut.lo[c])*values[c];
        need(lut.lookup(input,output));
        for(unsigned c=0;c<3;c++){const double value=.1+.2*x+.3*y+.4*z+c*.05;need(std::abs(output[c]-value*value*value)<1e-6);}
    }
    input[0]=-1.01;need(!lut.lookup(input,output));input[0]=1.01;need(!lut.lookup(input,output));
    input[0]=std::numeric_limits<double>::quiet_NaN();need(!lut.lookup(input,output));
    need(lut.contains({-1,0,2},{1,3,6}));need(!lut.contains({-1.01,0,2},{1,3,6}));
    std::cout<<"PASS 65-cubic endpoints, interior affine field, domain and invalid input\n";return 0;
}catch(const std::exception& error){std::cerr<<error.what()<<'\n';return 1;}
