// Vercel 서버 함수: 공공데이터 서비스키를 숨긴 채 응급의료기관의 위치(좌표)를 조회합니다. (국립중앙의료원)
// 병상 조회(api/beds.js)와 같은 환경 변수 DATA_KEY 를 씁니다.
const API = 'https://apis.data.go.kr/B552657/ErmctInfoInqireService/getEgytListInfoInqire';
const REGIONS = ['서울특별시','부산광역시','대구광역시','인천광역시','광주광역시','대전광역시','울산광역시','세종특별자치시','경기도','강원특별자치도','충청북도','충청남도','전북특별자치도','전라남도','경상북도','경상남도','제주특별자치도'];
const PAGES = 'https://chltmdfl.github.io';   // 이 주소의 화면도 서버를 부를 수 있게 허용

const tag = (xml, name) => (xml.match(new RegExp(`<${name}>([^<]*)</${name}>`)) || [])[1]?.trim() || '';

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', PAGES);
  res.setHeader('Cache-Control', 'no-store');
  const { region } = req.query;
  if (Object.keys(req.query).length !== 1 || !REGIONS.includes(region)) return res.status(400).json({ error: '지역을 확인해 주세요' });

  const key = (process.env.DATA_KEY || '').trim();
  if (!key) return res.status(500).json({ error: '서버에 DATA_KEY 환경 변수가 없습니다' });
  const serviceKey = /%[0-9A-F]{2}/i.test(key) ? key : encodeURIComponent(key);

  try {
    const upstream = await fetch(`${API}?serviceKey=${serviceKey}&Q0=${encodeURIComponent(region)}&pageNo=1&numOfRows=200`,
      { signal: AbortSignal.timeout(8000) });
    const xml = await upstream.text();
    if (!upstream.ok || tag(xml, 'resultCode') !== '00') return res.status(502).json({ error: '병원 위치를 받지 못했습니다' });
    const items = (xml.match(/<item>[\s\S]*?<\/item>/g) || [])
      .map(x => ({ hpid: tag(x, 'hpid'), name: tag(x, 'dutyName'), lat: +tag(x, 'wgs84Lat'), lng: +tag(x, 'wgs84Lon') }))
      .filter(h => h.hpid && h.lat > 32 && h.lat < 40 && h.lng > 123 && h.lng < 133);
    if (items.length) res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=86400');   // 병원 위치는 거의 바뀌지 않아 하루 저장
    return res.status(200).json({ items });
  } catch (error) {
    return res.status(502).json({ error: '공공데이터 서버에 연결하지 못했습니다' });   // 오류 내용에는 키가 섞일 수 있어 보내지 않음
  }
};
