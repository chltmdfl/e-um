// Vercel 서버 함수: 카카오 REST API 키를 숨긴 채 구급차 위치에서 병원까지의 도로 이동시간을 조회합니다.
// 키는 코드에 적지 말고 Vercel 프로젝트의 환경 변수 KAKAO_REST_KEY 에 넣으세요.
const API = 'https://apis-navi.kakaomobility.com/v1/directions';
const PAGES = 'https://chltmdfl.github.io';   // 이 주소의 화면도 서버를 부를 수 있게 허용
const HOSPITALS = {   // [위도, 경도]
  asan: [37.5267, 127.1083],
  anam: [37.5871, 127.0265],
  snu: [37.5797, 126.9990]
};

// 카카오에서 경로를 못 받았을 때 쓰는 공개 길찾기 (OpenStreetMap 도로 자료, 키 없음, 교통상황 미반영)
const OSRM = 'https://router.project-osrm.org/route/v1/driving/';
/* 요청을 한 번만 보내려고 구급차→병원1→구급차→병원2… 로 묻고, 구급차→병원 구간만 골라 씀 */
async function openPaths(lat, lng, places){
  try {
    const stops = places.flatMap(p => { const [a, b] = p.split(','); return [`${lng},${lat}`, `${b},${a}`]; }).join(';');
    const r = await fetch(`${OSRM}${stops}?overview=false&steps=true&geometries=geojson&continue_straight=false`,
      { headers: { 'User-Agent': 'e-route-demo/1.0' }, signal: AbortSignal.timeout(4500) });
    const legs = r.ok ? (await r.json()).routes?.[0]?.legs : null;
    return places.map((p, i) => legs?.[i * 2] ? thin(legs[i * 2].steps.flatMap(s => s.geometry.coordinates).map(([x, y]) => [+y.toFixed(5), +x.toFixed(5)])) : null);
  } catch (error) {
    return places.map(() => null);
  }
}

/* 지도에 그릴 도로 경로 [[위도, 경도], …]. 점이 많으면 300개 안팎으로 줄임 */
const pathOf = route => {
  const v = (route.sections || []).flatMap(s => (s.roads || []).flatMap(r => r.vertexes || []));   // 경도, 위도가 번갈아 들어 있음
  const points = [];
  for (let i = 0; i + 1 < v.length; i += 2) points.push([+v[i + 1].toFixed(5), +v[i].toFixed(5)]);
  return thin(points);
};
const thin = points => {
  const step = Math.ceil(points.length / 300) || 1;
  return points.filter((p, i) => i % step === 0 || i === points.length - 1);
};

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', PAGES);
  res.setHeader('Cache-Control', 'no-store');
  const { lat, lng, to } = req.query;
  // 소수점 셋째 자리(약 100m)까지의 국내 좌표만 받음: 정확한 위치를 남기지 않고, 같은 곳의 결과를 나눠 쓰기 위함
  const ok = v => typeof v === 'string' && /^\d{2,3}\.\d{3}$/.test(v);
  // to: 화면이 고른 병원 좌표 "위도,경도"를 최대 3곳까지 | 로 이어 보냄 (없으면 위의 세 병원)
  const places = to === undefined ? null : String(to).split('|');
  if (places && (places.length > 3 || !places.every(p => /^3\d\.\d{4},1[23]\d\.\d{4}$/.test(p)))) {
    return res.status(400).json({ error: '병원 위치를 확인해 주세요' });
  }
  if (Object.keys(req.query).length !== (places ? 3 : 2) || !ok(lat) || !ok(lng) || +lat < 33 || +lat > 39 || +lng < 124 || +lng > 132) {
    return res.status(400).json({ error: '위치를 확인해 주세요' });
  }
  const key = (process.env.KAKAO_REST_KEY || '').trim();
  if (!key && !places) return res.status(500).json({ error: '서버에 KAKAO_REST_KEY 환경 변수가 없습니다' });

  // 병원 하나가 실패해도 나머지는 보냄 (실패한 병원은 null, 화면에서 거리로 계산)
  const one = async ([hLat, hLng]) => {
    try {
      const r = await fetch(`${API}?origin=${lng},${lat}&destination=${hLng},${hLat}&priority=TIME&summary=${places ? 'false' : 'true'}`,
        { headers: { Authorization: `KakaoAK ${key}` }, signal: AbortSignal.timeout(places ? 4000 : 6000) });
      const route = r.ok ? (await r.json()).routes?.[0] : null;
      const seconds = route?.result_code === 0 ? route.summary?.duration : null;
      if (!Number.isFinite(seconds)) return null;
      const minutes = Math.max(1, Math.round(seconds / 60));
      return places ? { minutes, path: pathOf(route) } : minutes;
    } catch (error) {
      return null;   // 오류 내용에는 키가 섞일 수 있어 보내지 않음
    }
  };
  const ids = Object.keys(HOSPITALS);
  if (places) {
    const found = key ? await Promise.all(places.map(p => one(p.split(',')))) : places.map(() => null);
    const spare = found.includes(null) ? await openPaths(lat, lng, places) : [];
    const paths = found.map((f, i) => f?.path?.length ? f.path : spare[i] || null);
    if (paths.every(p => !p)) return res.status(502).json({ error: '길찾기 서버에서 답을 받지 못했습니다' });
    /* 같은 위치의 결과를 나눠 씀: 카카오는 2분, 교통상황이 없는 공개 길찾기는 하루 */
    if (!paths.includes(null)) res.setHeader('Cache-Control', `public, max-age=0, s-maxage=${found.every(Boolean) ? 120 : key ? 60 : 86400}`);
    return res.status(200).json({ minutes: found.map(f => f && f.minutes), paths, by: found.map((f, i) => f?.path?.length ? 'kakao' : spare[i] ? 'osm' : null) });
  }
  const times = await Promise.all(ids.map(id => one(HOSPITALS[id])));
  if (times.every(t => t === null)) return res.status(502).json({ error: '길찾기 서버에서 답을 받지 못했습니다' });
  // 모두 성공한 결과는 2분 동안 나눠 써서 조회 횟수를 아낌
  if (!times.includes(null)) res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=120');
  return res.status(200).json({ minutes: Object.fromEntries(ids.map((id, i) => [id, times[i]])) });
};
