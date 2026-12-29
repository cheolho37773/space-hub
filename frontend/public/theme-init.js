// 앱 모듈보다 먼저 실행하는 same-origin 초기화. OS 설정은 사용하지 않는다.
(function () {
  var theme = 'light';
  try {
    if (window.localStorage.getItem('space-hub.theme') === 'dark') {
      theme = 'dark';
    }
  } catch {
    // 저장소가 차단되면 라이트 기본값을 유지한다.
  }
  var color = theme === 'dark' ? '#12151D' : '#F7F8FA';
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  document.documentElement.style.backgroundColor = color;
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', color);
  }
})();
