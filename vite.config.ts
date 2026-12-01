import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/accra-pulse/',
  plugins: [react()],
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
