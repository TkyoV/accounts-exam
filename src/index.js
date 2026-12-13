const J=(o,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{'Content-Type':'application/json'}});
const lim=(s,n)=>String(s??'').slice(0,n);

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    const p = url.pathname.slice(5);
    try {
      if (req.method === 'POST' && p === 'start') {
        const b = await req.json();
        await env.DB.prepare('INSERT OR IGNORE INTO attempts (id,student_name,started_at) VALUES (?,?,?)')
          .bind(lim(b.id,40), lim(b.name,60), lim(b.started,40)).run();
        return J({ok:true});
      }
      if (req.method === 'POST' && p === 'answer') {
        const b = await req.json();
        const id = lim(b.attempt_id,40), qid = lim(b.question_id,20);
        await env.DB.prepare('DELETE FROM answers WHERE attempt_id=? AND question_id=?').bind(id,qid).run();
        await env.DB.prepare('INSERT INTO answers (attempt_id,question_id,section,answer_text,image_data,auto_marks,max_marks,manual_marks,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
          .bind(id,qid,lim(b.section,20),lim(b.answer_text,5000),lim(b.image_data,900000),
                Number(b.auto_marks)||0,Number(b.max_marks)||0,b.manual_marks==null?null:Number(b.manual_marks),new Date().toISOString()).run();
        return J({ok:true});
      }
      if (req.method === 'POST' && p === 'finish') {
        const b = await req.json();
        await env.DB.prepare('UPDATE attempts SET finished_at=?,auto_score=?,auto_total=?,manual_score=?,total_score=?,max_score=? WHERE id=?')
          .bind(lim(b.finished,40),Number(b.auto_score)||0,Number(b.auto_total)||0,Number(b.manual_score)||0,Number(b.total_score)||0,Number(b.max_score)||0,lim(b.id,40)).run();
        return J({ok:true});
      }
      if (req.method === 'GET' && (p === 'results' || p === 'attempt')) {
        if (!env.ADMIN_KEY || req.headers.get('x-admin-key') !== env.ADMIN_KEY) return J({error:'unauthorized'},401);
        if (p === 'results') {
          const r = await env.DB.prepare('SELECT id,student_name,started_at,finished_at,total_score,max_score FROM attempts ORDER BY started_at DESC LIMIT 100').all();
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
