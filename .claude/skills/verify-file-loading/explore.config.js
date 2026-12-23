// verify-file-loading 専用の vitest 設定。ふだんの `pnpm run test:run` には含まれない。
// 分担（shard）ごとに 1 プロジェクトを立て、別プロセスで並べて走らせる。
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const shards = Number(process.env.VFL_SHARDS ?? 1);

export default defineConfig({
    root,
    test: {
        projects: Array.from({ length: shards }, (_, i) => ({
            root,
            plugins: [react()],
            test: {
                name: `shard-${i + 1}`,
                globals: true,
                environment: 'jsdom',
                setupFiles: path.join(root, 'src/__tests__/setup.js'),
                include: ['.claude/skills/verify-file-loading/explore.check.jsx'],
                exclude: ['**/node_modules/**'],
                testTimeout: 600000,
                provide: { shard: i, shards },
            },
        })),
    },
});
