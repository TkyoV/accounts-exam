const J=(o,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{'Content-Type':'application/json'}});
const lim=(s,n)=>String(s??'').slice(0,n);

async function recalc(env,id){
  const r=await env.DB.prepare('SELECT COALESCE(SUM(COALESCE(manual_marks,auto_marks,0)),0) AS t FROM answers WHERE attempt_id=?').bind(id).first();
  await env.DB.prepare('UPDATE attempts SET total_score=? WHERE id=?').bind(Number(r.t)||0,id).run();
  return Number(r.t)||0;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    const p = url.pathname.slice(5);
    const isAdmin = () => env.ADMIN_KEY && req.headers.get('x-admin-key') === env.ADMIN_KEY;
    try {
      if (req.method === 'POST' && p === 'start') {
        const b = await req.json();
        await env.DB.prepare('INSERT OR IGNORE INTO attempts (id,student_name,started_at,max_score) VALUES (?,?,?,80)')
          .bind(lim(b.id,40), lim(b.name,60), lim(b.started,40)).run();
        return J({ok:true});
      }
      if (req.method === 'POST' && p === 'answer') {
        const b = await req.json();
        const id = lim(b.attempt_id,40), qid = lim(b.question_id,20);
        await env.DB.prepare('DELETE FROM answers WHERE attempt_id=? AND question_id=?').bind(id,qid).run();
        await env.DB.prepare('INSERT INTO answers (attempt_id,question_id,section,answer_text,image_data,auto_marks,max_marks,manual_marks,created_at) VALUES (?,?,?,?,?,?,?,NULL,?)')
          .bind(id,qid,lim(b.section,20),lim(b.answer_text,5000),lim(b.image_data,900000),
                Number(b.auto_marks)||0,Number(b.max_marks)||0,new Date().toISOString()).run();
        const t = await recalc(env,id);
        await env.DB.prepare('UPDATE attempts SET max_score=? WHERE id=?').bind(Number(b.exam_max)||80,id).run();
        return J({ok:true,total:t});
      }
      if (req.method === 'POST' && p === 'finish') {
        const b = await req.json();
        const id = lim(b.id,40);
        await env.DB.prepare('UPDATE attempts SET finished_at=?,max_score=? WHERE id=?')
          .bind(lim(b.finished,40),Number(b.max_score)||80,id).run();
        const t = await recalc(env,id);
        return J({ok:true,total:t});
      }
      if (req.method === 'POST' && p === 'mark') {
        if (!isAdmin()) return J({error:'unauthorized'},401);
        const b = await req.json();
        const row = await env.DB.prepare('SELECT max_marks FROM answers WHERE id=? AND attempt_id=?').bind(Number(b.answer_id),lim(b.attempt_id,40)).first();
        if (!row) return J({error:'not found'},404);
        const m = Math.max(0, Math.min(Number(row.max_marks)||0, Number(b.marks)||0));
        await env.DB.prepare('UPDATE answers SET manual_marks=? WHERE id=?').bind(m,Number(b.answer_id)).run();
        const t = await recalc(env,lim(b.attempt_id,40));
        return J({ok:true,total:t});
      }
      if (req.method === 'GET' && (p === 'results' || p === 'attempt')) {
        if (!isAdmin()) return J({error:'unauthorized'},401);
        if (p === 'results') {
          const r = await env.DB.prepare(
            'SELECT a.id,a.student_name,a.started_at,a.finished_at,a.max_score AS exam_max,'+
            'COALESCE((SELECT SUM(COALESCE(manual_marks,auto_marks,0)) FROM answers WHERE attempt_id=a.id),0) AS live_total,'+
            '(SELECT COUNT(*) FROM answers WHERE attempt_id=a.id) AS answered '+
            'FROM attempts a ORDER BY a.started_at DESC LIMIT 100').all();
          return J(r.results);
        }
        const id = url.searchParams.get('id');
        const a = await env.DB.prepare('SELECT * FROM attempts WHERE id=?').bind(id).first();
        const r = await env.DB.prepare('SELECT * FROM answers WHERE attempt_id=? ORDER BY id').bind(id).all();
        return J({attempt:a, answers:r.results});
      }
      return J({error:'not found'},404);
    } catch (e) {
      return J({error:String(e.message||e)},500);
    }
  }
};
