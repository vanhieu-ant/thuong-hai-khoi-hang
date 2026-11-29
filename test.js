// Kiểm thử tự động: 1 quản trò + 6 người chơi chạy hết 24 câu, thử các kiểu gian lận
const http=require('http');const Q=require('./questions.json').questions;
const B='http://127.0.0.1:3111';
const post=(p,b)=>fetch(B+'/api/'+p,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}).then(async r=>({ok:r.ok,status:r.status,...await r.json()}));
function stream(url,cb){const c=new AbortController();fetch(B+url,{signal:c.signal}).then(async r=>{const rd=r.body.getReader(),dec=new TextDecoder();let buf='';for(;;){const {value,done}=await rd.read();if(done)break;buf+=dec.decode(value);let i;while((i=buf.indexOf('\n\n'))>=0){const ev=buf.slice(0,i);buf=buf.slice(i+2);const m=ev.match(/data: (.*)/);if(m)cb(JSON.parse(m[1]));}}}).catch(()=>{});return c;}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let fails=0;const ok=(c,m)=>{if(!c){fails++;console.log('FAIL',m)}else console.log('ok  ',m)};
(async()=>{
  const {pin,key}=await post('create',{});let H=null;stream(`/api/stream?pin=${pin}&role=host&key=${key}`,s=>H=s);
  const P=[];
  for(let i=0;i<6;i++){const j=await post('join',{pin,name:'SV'+i,company:i<3?'Cty A':'Cty B'});P.push({token:j.token,S:null,i});stream(`/api/stream?pin=${pin}&role=player&token=${j.token}`,s=>P[i].S=s);}
  ok((await post('join',{pin,name:'sv0'})).status===400,'tên trùng bị từ chối');
  await sleep(500);ok(H.n===6,'host thấy 6 người');
  await post('host',{pin,key,action:'next'});await sleep(200); // intro
  const hostNext=()=>post('host',{pin,key,action:'next'});
  let totalChecks=0;
  for(let r=0;r<3;r++){
    ok(H.phase==='intro'&&H.round.i===r,'intro chặng '+(r+1));
    await hostNext();await sleep(200);
    const n=H.round.qs;
    for(let k=0;k<n;k++){
      if(r===2){ok(H.phase==='bet','giai đoạn đặt cược');
        if(k===0){await post('card',{pin,token:P[0].token,on:true});await post('card',{pin,token:P[1].token,on:true});}
        await hostNext();await sleep(200);}
      ok(H.phase==='question','câu hỏi mở');
      const q=Q.find(x=>x.q===H.q);
      // rò rỉ đáp án?
      const raw=JSON.stringify(P[0].S)+JSON.stringify(H);
      ok(!raw.includes('"explain"')&&!raw.includes('"correct"')&&!raw.includes('correctIdx'),'trạng thái khi đang thi không chứa đáp án (câu '+(k+1)+')');
      const ans=(p,good)=>{const S=p.S;
        if(q.type==='mc'){const idx=S.options.indexOf(q.options[q.answer]);return good?idx:(idx+1)%4;}
        if(q.type==='order'){return good?q.answer.map(o=>S.items.indexOf(q.items[o])):[...S.items.keys()];}
        if(q.type==='fill')return good?q.blanks.map(b=>b[0]):q.blanks.map(()=>'sai');
        return good?(q.display||q.accept[0]):'Tôi không biết';};
      // người 0..3 đúng, 4 sai, 5 không trả lời
      const res=[];for(let i=0;i<5;i++)res.push(post('answer',{pin,token:P[i].token,ans:ans(P[i],i<4)}));
      await Promise.all(res);
      ok((await post('answer',{pin,token:P[0].token,ans:ans(P[0],false)})).status===409,'không được đổi/gửi lại đáp án');
      if(q.type==='mc'&&k===0)ok(new Set(P.map(p=>p.S.options.join('|'))).size>1,'mỗi người thấy thứ tự lựa chọn khác nhau');
      await sleep(500);
      ok(H.answered===5,'host đếm 5/6 đã trả lời');
      await hostNext();await sleep(250);ok(H.phase==='reveal','mở đáp án');
      ok(P[0].S.me.res.ok&&!P[4].S.me.res.ok&&P[5].S.me.res.answered===false,'chấm đúng/sai/bỏ trống (câu '+(k+1)+')');
      ok((await post('answer',{pin,token:P[5].token,ans:0})).status===409,'trả lời sau khi đóng bị chặn');
      if(r===2&&k===0){ok(P[0].S.me.res.delta>=40&&P[1].S.me.res.delta>=40,'thẻ 双倍卡 nhân đôi: +'+P[0].S.me.res.delta);}
      if(k<n-1||true)await hostNext();await sleep(250);
    }
    ok(H.phase==='roundend','kết thúc chặng');
    if(r===0)ok(P[0].S.me.licence&&!P[4].S.me.licence&&H.bonusNames.length===4,'营业执照 cấp đúng cho người đúng ≥5 câu');
    await hostNext();await sleep(250);
  }
  ok(H.phase==='final','kết quả chung cuộc');
  console.log('Điểm:',H.players.map(p=>p.name+'='+p.score).join(' '));
  ok(P[0].S.me.rank<=4&&P[4].S.me.rank>P[0].S.me.rank,'xếp hạng hợp lý');
  ok((await fetch(B+'/api/export?pin='+pin+'&key=bad')).status===403,'xuất CSV cần khóa quản trò');
  ok((await post('host',{pin,key:'bad',action:'next'})).status===403,'người chơi không thể điều khiển game');
  console.log(fails?('\n'+fails+' LỖI'):'\nTẤT CẢ ĐẠT');process.exit(fails?1:0);
})();
