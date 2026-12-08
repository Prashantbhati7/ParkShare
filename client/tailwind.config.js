/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#0D1012',
        surface: '#14191D',
        elevated: '#1B2228',
        border: {
          DEFAULT: '#263038',
          strong: '#36434E',
        },
        ink: {
          DEFAULT: '#F4F6F8',
          secondary: '#9BA7B4',
          muted: '#667380',
        },
        signal: {
          DEFAULT: '#E59A24',
          hover: '#F0AD3E',
          subtle: 'rgba(229, 154, 36, 0.14)',
        },
        bay: {
          emerald: '#22A06B',
          emeraldSubtle: 'rgba(34, 160, 107, 0.14)',
          crimson: '#D94848',
          crimsonSubtle: 'rgba(217, 72, 72, 0.14)',
        },
      },
      fontFamily: {
        sans: ['"Space Grotesk"', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['"Space Grotesk"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        panel: '0 10px 28px rgba(0, 0, 0, 0.48)',
        curb: '4px 4px 0 rgba(229, 154, 36, 0.28)',
      },
    },
  },
  plugins: [],
};
