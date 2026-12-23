// Vercel 서버 함수: 공공데이터 서비스키를 숨긴 채 응급실 가용병상을 대신 조회합니다.
// 키는 코드에 적지 말고 Vercel 프로젝트의 환경 변수 DATA_KEY 에 넣으세요.
const API = 'https://apis.data.go.kr/B552657/ErmctInfoInqireService/getEmrrmRltmUsefulSckbdInfoInqire';
const REGIONS = ['서울특별시','부산광역시','대구광역시','인천광역시','광주광역시','대전광역시','울산광역시','세종특별자치시','경기도','강원특별자치도','충청북도','충청남도','전북특별자치도','전라남도','경상북도','경상남도','제주특별자치도'];
const PAGES = 'https://chltmdfl.github.io';   // 이 주소의 화면도 서버를 부를 수 있게 허용

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', PAGES);
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  const fail = (status, message) => res.status(status).send(`<response><header><resultCode>99</resultCode><resultMsg>${message}</resultMsg></header></response>`);

  // 정해진 지역 하나만 받음 (다른 값을 붙여 호출 한도를 쓰지 못하게)
  const { region } = req.query;
  if (Object.keys(req.query).length !== 1 || !REGIONS.includes(region)) return fail(400, '지역을 확인해 주세요');

  const key = (process.env.DATA_KEY || '').trim();
  if (!key) return fail(500, '서버에 DATA_KEY 환경 변수가 없습니다');
  const serviceKey = /%[0-9A-F]{2}/i.test(key) ? key : encodeURIComponent(key);

  try {
    const upstream = await fetch(`${API}?serviceKey=${serviceKey}&STAGE1=${encodeURIComponent(region)}&pageNo=1&numOfRows=100`,
      { signal: AbortSignal.timeout(8000) });
    const body = await upstream.text();
    // 성공한 결과는 30초 동안 저장해 두고 나눠 씀: 여러 사람이 3초마다 물어도 원본 호출은 줄어듦
    if (upstream.ok && body.includes('<resultCode>00</resultCode>')) {
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=30');
    }
    return res.status(upstream.status).send(body);
  } catch (error) {
    return fail(502, '공공데이터 서버에 연결하지 못했습니다');   // 오류 내용에는 키가 섞일 수 있어 보내지 않음
  }
};
