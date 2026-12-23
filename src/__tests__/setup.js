import '@testing-library/jest-dom';
import React from 'react';
import { vi } from 'vitest';

// Mock Plotly to avoid Canvas/WebGL errors in jsdom
// App.jsx は factory pattern を使うので react-plotly.js/factory を差し替える
vi.mock('react-plotly.js/factory', () => ({
    default:
        () =>
        ({ data, layout, config, ...props }) => {
            // 描画に渡された最新の data / layout / onRelayout をテストから使えるようにしておく
            globalThis.__plotProps = {
                data,
                layout,
                config,
                onRelayout: props.onRelayout,
            };
            return React.createElement('div', {
                'data-testid': 'plotly-mock',
                ...props,
            });
        },
}));
vi.mock('plotly.js-dist-min', () => ({ default: {} }));

// Mock HTMLCanvasElement.getContext if needed
HTMLCanvasElement.prototype.getContext = vi.fn();

// Mock URL.createObjectURL
global.URL.createObjectURL = vi.fn(() => 'mock-url');
