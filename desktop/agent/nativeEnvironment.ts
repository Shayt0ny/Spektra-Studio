/** Headless Windows jobs retain their explicit precise-CPU policy. */
export function nativeEnvironment(platform: NodeJS.Platform, inherited: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = { ...inherited };
  if (platform === 'win32') {
    env.SPEKTRAFILM_NATIVE_CPU64 = '1';
    env.SPEKTRAFILM_GPU_OUTPUT = '0';
    delete env.SPEKTRAFILM_CPU_PRINT_LUT;
    delete env.SPEKTRAFILM_CPU_DRIVER;
    delete env.SPEKTRAFILM_VULKAN_DEVICE;
  }
  return env;
}
