import js from '@eslint/js'

export default [
  {
    ignores: [
      'coverage/',
      'scripts/netease/home.js',
      'scripts/youtube/response.js',
    ],
  },
  js.configs.recommended,
  {
    files: ['scripts/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: {
        $request: 'readonly',
        $response: 'readonly',
        $done: 'readonly',
        $argument: 'readonly',
      },
    },
  },
  {
    files: ['src/netease/**/*.js', 'src/youtube/**/*.js'],
    languageOptions: {
      globals: {
        $request: 'readonly',
        $response: 'readonly',
        $done: 'readonly',
        $argument: 'readonly',
      },
    },
  },
  {
    files: ['src/youtube/**/*.js'],
    languageOptions: { globals: { console: 'readonly' } },
  },
  {
    files: ['tools/**/*.js'],
    languageOptions: { globals: { process: 'readonly', console: 'readonly' } },
  },
]
