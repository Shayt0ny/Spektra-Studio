import { expect, it } from 'vitest';
import { nativeEnvironment } from './nativeEnvironment';

it('keeps explicit Windows CPU jobs precise despite inherited render experiments', () => {
  const inherited = { PATH: 'owned tools', SPEKTRAFILM_GPU_OUTPUT: '1', SPEKTRAFILM_NATIVE_CPU64: '0',
    SPEKTRAFILM_CPU_PRINT_LUT: '65', SPEKTRAFILM_CPU_DRIVER: 'old driver', SPEKTRAFILM_VULKAN_DEVICE: '999' };
  expect(nativeEnvironment('win32', inherited)).toEqual({ PATH: 'owned tools', SPEKTRAFILM_GPU_OUTPUT: '0', SPEKTRAFILM_NATIVE_CPU64: '1' });
  expect(inherited.SPEKTRAFILM_CPU_PRINT_LUT).toBe('65');
  expect(nativeEnvironment('linux', inherited)).toEqual(inherited);
});
