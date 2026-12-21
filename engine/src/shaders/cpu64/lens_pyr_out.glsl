// Scalar binary64 equivalent of spk_lens_pyr_out's shared-memory gather.
// Each output owns its reads; the CPU needs neither tiles nor GPU barriers.
void main() {
    uint i = invocation, W = meta[1], H = meta[0], Hc = meta[2], Wc = meta[3];
    uint R = meta[4], row0 = meta[5], n = meta[6], Q = R + 1u;
    if (i >= W * n) return;
    uint gx = i % W, gy = row0 + i / W;
    const float ev[3] = float[3](5.0/16.0,10.0/16.0,1.0/16.0);
    const float od[3] = float[3](1.0/16.0,10.0/16.0,5.0/16.0);
    bool ox = (gx & 1u) != 0u, oy = (gy & 1u) != 0u;
    vec3 up = vec3(0.0);
    for (uint a = 0u; a < 3u; ++a) {
        vec3 acc = vec3(0.0);
        int cy = clamp(int(gy/2u)+int(a)-1,0,int(Hc)-1);
        for (uint b = 0u; b < 3u; ++b) {
            int cx = clamp(int(gx/2u)+int(b)-1,0,int(Wc)-1);
            acc += (ox ? od[b] : ev[b]) * SPK_LD3(A1,uint(cy)*Wc+uint(cx));
        }
        up += (oy ? od[a] : ev[a]) * acc;
    }
    vec3 e0 = SPK_LD3(E,gy*W+gx);
    vec3 core = vec3(c[3],c[4],c[5])*scatter_source(e0);
    for (int dy=-int(R);dy<=int(R);++dy) for (int dx=-int(R);dx<=int(R);++dx) {
        if (dx==0 && dy==0) continue;
        int sy=clamp(int(gy)+dy,0,int(H)-1), sx=clamp(int(gx)+dx,0,int(W)-1);
        uint a=uint(min(abs(dx),abs(dy))), b=uint(max(abs(dx),abs(dy)));
        uint k=3u+3u*(a*Q+b);
        core += vec3(c[k],c[k+1u],c[k+2u])*spk_q16v(scatter_source(SPK_LD3(E,uint(sy)*W+uint(sx))));
    }
    vec3 result=vec3(c[0],c[1],c[2])*e0+core+up;
    SPK_ST3(dst,i,result);
}
