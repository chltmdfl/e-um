// Vercel 서버 함수: 카카오 REST API 키를 숨긴 채 구급차 위치에서 병원까지의 도로 이동시간을 조회합니다.
// 키는 코드에 적지 말고 Vercel 프로젝트의 환경 변수 KAKAO_REST_KEY 에 넣으세요.
const API = 'https://apis-navi.kakaomobility.com/v1/directions';
const PAGES = 'https://chltmdfl.github.io';   // 이 주소의 화면도 서버를 부를 수 있게 허용
const HOSPITALS = {   // [위도, 경도]
  asan: [37.5267, 127.1083],
  anam: [37.5871, 127.0265],
  snu: [37.5797, 126.9990]
};

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', PAGES);
  res.setHeader('Cache-Control', 'no-store');
  const { lat, lng } = req.query;
  // 소수점 셋째 자리(약 100m)까지의 국내 좌표만 받음: 정확한 위치를 남기지 않고, 같은 곳의 결과를 나눠 쓰기 위함
  const ok = v => typeof v === 'string' && /^\d{2,3}\.\d{3}$/.test(v);
  if (Object.keys(req.query).length !== 2 || !ok(lat) || !ok(lng) || +lat < 33 || +lat > 39 || +lng < 124 || +lng > 132) {
    return res.status(400).json({ error: '위치를 확인해 주세요' });
  }
  const key = (process.env.KAKAO_REST_KEY || '').trim();
  if (!key) return res.status(500).json({ error: '서버에 KAKAO_REST_KEY 환경 변수가 없습니다' });

  // 병원 하나가 실패해도 나머지는 보냄 (실패한 병원은 null, 화면에서 거리로 계산)
  const one = async ([hLat, hLng]) => {
    try {
      const r = await fetch(`${API}?origin=${lng},${lat}&destination=${hLng},${hLat}&priority=TIME&summary=true`,
        { headers: { Authorization: `KakaoAK ${key}` }, signal: AbortSignal.timeout(6000) });
      const route = r.ok ? (await r.json()).routes?.[0] : null;
      const seconds = route?.result_code === 0 ? route.summary?.duration : null;
      return Number.isFinite(seconds) ? Math.max(1, Math.round(seconds / 60)) : null;
    } catch (error) {
      return null;   // 오류 내용에는 키가 섞일 수 있어 보내지 않음
    }
  };
  const ids = Object.keys(HOSPITALS);
  const times = await Promise.all(ids.map(id => one(HOSPITALS[id])));
  if (times.every(t => t === null)) return res.status(502).json({ error: '길찾기 서버에서 답을 받지 못했습니다' });
  // 모두 성공한 결과는 2분 동안 나눠 써서 조회 횟수를 아낌
  if (!times.includes(null)) res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=120');
  return res.status(200).json({ minutes: Object.fromEntries(ids.map((id, i) => [id, times[i]])) });
};
