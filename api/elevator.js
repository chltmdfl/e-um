// Vercel 서버 함수: 공공데이터 인증키를 숨긴 채 승강기 정보를 조회합니다. (한국승강기안전공단)
// 키는 코드에 적지 말고 Vercel 프로젝트의 환경 변수 ELEVATOR_KEY 에 넣으세요.
//   ?no=8088381                              승강기 고유번호로 조회 (건물별승강기정보)
//   ?name=건물명&sido=서울&sigungu=종로구      건물로 조회, 내부 크기·문 폭 포함 (건물별승강기제원정보)
const API = 'https://apis.data.go.kr/B553664';
const PAGES = 'https://chltmdfl.github.io';   // 이 주소의 화면도 서버를 부를 수 있게 허용
// 화면에 필요한 항목만 골라 보냄
const BY_NO = ['buldNm', 'address1', 'elevatorNo', 'elvtrAsignNo', 'elvtrKindNm', 'elvtrSttsNm', 'installationPlace', 'ratedCap', 'liveLoad', 'shuttleSection', 'applcEnDt', 'resultNm'];
const BY_NAME = ['buldNm', 'sido', 'sigungu', 'elvtrUniqueNo', 'elvtrAsignNo', 'elvtrKindNm', 'elvtrSttsNm', 'installationPlace', 'ratedCap', 'liveLoad', 'shuttleSection', 'carWidth', 'carInLength', 'doorWidth', 'doorHeight', 'applcEnDt'];

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '').trim() : '';
};

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', PAGES);
  res.setHeader('Cache-Control', 'no-store');
  const { no, name, sido, sigungu } = req.query;
  const asked = Object.keys(req.query).sort().join();
  const word = v => typeof v === 'string' && /^[가-힣A-Za-z0-9 ()·-]{2,40}$/.test(v);

  let path, fields;
  if (asked === 'no' && /^\d{7}$/.test(no)) {
    path = `BuldElevatorService/getBuldElvtrList?elevator_no=${no}`;
    fields = BY_NO;
  } else if (asked === 'name,sido,sigungu' && [name, sido, sigungu].every(word)) {
    path = `ElevatorSpecService/getElvtrSpecV1?pageNo=1&numOfRows=50&buld_nm=${encodeURIComponent(name)}&sido=${encodeURIComponent(sido)}&sigungu=${encodeURIComponent(sigungu)}`;
    fields = BY_NAME;
  } else {
    return res.status(400).json({ error: '승강기 번호 또는 건물명·시도·시군구를 확인해 주세요' });
  }

  const key = (process.env.ELEVATOR_KEY || '').trim();
  if (!key) return res.status(500).json({ error: '서버에 ELEVATOR_KEY 환경 변수가 없습니다' });
  const serviceKey = /%[0-9A-F]{2}/i.test(key) ? key : encodeURIComponent(key);

  try {
    const upstream = await fetch(`${API}/${path}&serviceKey=${serviceKey}`, { signal: AbortSignal.timeout(8000) });
    const xml = await upstream.text();
    const code = tag(xml, 'resultCode') || tag(xml, 'returnReasonCode');
    // 원본 오류 글에는 키가 섞일 수 있어 번호만 보냄
    if (!upstream.ok || !/^0+$/.test(code)) return res.status(502).json({ error: '승강기 데이터를 받지 못했습니다', status: upstream.status, code: code.slice(0, 4) });
    const items = (xml.match(/<item>[\s\S]*?<\/item>/g) || []).map(x => Object.fromEntries(fields.map(f => [f, tag(x, f)])));
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=86400');   // 거의 바뀌지 않는 정보라 하루 저장
    return res.status(200).json({ total: Number(tag(xml, 'totalCount')) || items.length, items });
  } catch (error) {
    return res.status(502).json({ error: '공공데이터 서버에 연결하지 못했습니다' });
  }
};
