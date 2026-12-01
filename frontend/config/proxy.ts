export function resolveLocalServer(mode: string, configuredTarget?: string) {
  if (mode !== 'development' && mode !== 'production' && mode !== 'qa') {
    throw new Error('지원하는 웹 실행 모드는 development, production, qa입니다.');
  }

  const qa = mode === 'qa';
  const target = qa ? 'http://127.0.0.1:3001' : 'http://127.0.0.1:43121';

  if (configuredTarget !== undefined && configuredTarget !== target) {
    throw new Error(`API_PROXY_TARGET은 현재 모드의 주소 ${target}만 사용할 수 있습니다.`);
  }

  return {
    host: '127.0.0.1',
    port: qa ? 5174 : 43122,
    strictPort: true,
    proxy: { '/api': { target } },
  };
}
