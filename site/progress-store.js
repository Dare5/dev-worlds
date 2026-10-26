/* ---------------- progressStore (PHASE 2: local + cloud) ----------------
 * The ONLY place the app reads/writes progress, and the ONLY file that knows
 * Supabase exists. See dev-worlds-backend-brief.md §7 for the interface.
 *
 * How it works:
 *  - Reads are synchronous, from an in-memory copy mirrored to localStorage,
 *    so the UI is instant and works offline / as a guest.
 *  - When signed in, cloud work happens in the background. sync() pulls the
 *    cloud, unions it with local (progress only ever grows), pushes anything
 *    the cloud is missing, then fires onChange so the UI can redraw.
 *  - If Supabase is missing, misconfigured, paused or offline, everything
 *    quietly keeps working as a guest.                                       */
const progressStore=(()=>{
  const KEY="devworlds:progress:v2", LEGACY_KEY="devworlds:progress:v1";
  const OWNER_KEY="devworlds:owner", JUST_SIGNED_IN="devworlds:justSignedIn";

  /* ---------- local layer ---------- */
  const k=(book,series,ch)=>book+"|"+series+"|"+ch;
  const pad=n=>String(n).padStart(2,"0");
  const dstr=d=>d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate()); // local day, YYYY-MM-DD
  // Phase 1 stored unpadded dates ("2026-1-5"); normalise so string compares work
  function normDate(s){if(!s)return null;const p=String(s).split("-");return p.length===3?p[0]+"-"+pad(p[1])+"-"+pad(p[2]):null;}
  function blank(){return {cleared:{},streak:{count:0,last:null},firstClearShown:false};}
  function read(key){try{return localStorage.getItem(key);}catch(e){return null;}}
  function write(key,val){try{val==null?localStorage.removeItem(key):localStorage.setItem(key,val);}catch(e){}}
  let legacy=false;
  function load(){
    try{
      let r=read(KEY);
      if(!r){r=read(LEGACY_KEY);legacy=!!r;}
      if(r){const s=Object.assign(blank(),JSON.parse(r));s.streak.last=normDate(s.streak.last);return s;}
    }catch(e){}
    return blank();
  }
  function save(){write(KEY,JSON.stringify(state));}
  let state=load();
  function isCleared(book,series,ch){return !!state.cleared[k(book,series,ch)];}
  function clearedCount(book,series,order){return order.filter(ch=>isCleared(book,series,ch)).length;}
  // status derived from clear order: a chapter is "open" only if every earlier one is cleared
  function chapterStatus(book,series,ch,order){
    if(isCleared(book,series,ch))return "done";
    const idx=order.indexOf(ch);
    for(let i=0;i<idx;i++){if(!isCleared(book,series,order[i]))return "locked";}
    return "open";
  }
  function currentChapter(book,series,order){
    for(const ch of order){if(!isCleared(book,series,ch))return ch;}
    return order[order.length-1]; // all done → rest on the finale
  }
  function bumpStreak(){
    const today=dstr(new Date());
    if(state.streak.last===today)return;
    const y=new Date();y.setDate(y.getDate()-1);
    state.streak.count = state.streak.last===dstr(y) ? state.streak.count+1 : 1;
    state.streak.last=today;
  }
  // merge rule (brief §7): higher count wins, latest active day wins
  function mergeStreak(a,b){
    const last=[a.last,b.last].filter(Boolean).sort().pop()||null;
    return {count:Math.max(a.count||0,b.count||0),last};
  }

  /* ---------- listeners ---------- */
  const changeCbs=[], authCbs=[];
  function emit(){changeCbs.forEach(cb=>{try{cb();}catch(e){console.error(e);}});}
  function emitAuth(info){authCbs.forEach(cb=>{try{cb(user,info||{});}catch(e){console.error(e);}});}

  /* ---------- cloud layer (Supabase) ---------- */
  let sb=null, user=null, status="unavailable"; // unavailable | guest | syncing | synced | offline
  function connect(){
    const cfg=window.DW_CONFIG||{};
    if(!cfg.supabaseUrl||!cfg.supabaseKey||!window.supabase)return;
    try{
      sb=window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseKey,{
        auth:{flowType:"pkce",persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storageKey:"devworlds:auth"}
      });
      status="guest";
    }catch(e){sb=null;}
  }
  function toUser(u){
    const m=u.user_metadata||{};
    return {id:u.id,email:u.email||"",name:m.full_name||m.name||u.email||"Player",avatar:m.avatar_url||m.picture||""};
  }
  function setStatus(s){if(status!==s){status=s;emit();}}
  function forgetLocal(){
    state=blank();save();write(OWNER_KEY,null);
  }
  // a user just appeared (page load with a session, or back from Google)
  function adopt(){
    const owner=read(OWNER_KEY);
    // never merge another account's cached progress into this one
    if(owner&&owner!==user.id)state=blank();
    write(OWNER_KEY,user.id);save();
    emit();
    sync();
  }
  let syncing=null;
  function sync(){
    if(!sb||!user)return Promise.resolve(false);
    if(syncing)return syncing;
    const uid=user.id;
    setStatus("syncing");
    syncing=(async()=>{
      try{
        const [pr,cp]=await Promise.all([
          sb.from("profiles").select("streak_count,last_active").eq("id",uid).maybeSingle(),
          sb.from("chapter_progress").select("book_id,series_n,chapter_id").eq("user_id",uid).eq("game_cleared",true)
        ]);
        if(pr.error)throw pr.error;
        if(cp.error)throw cp.error;
        if(!user||user.id!==uid)return false; // signed out mid-flight
        // pull: union cloud into local
        const inCloud=new Set(cp.data.map(r=>k(r.book_id,r.series_n,r.chapter_id)));
        let changed=false;
        inCloud.forEach(key=>{if(!state.cleared[key]){state.cleared[key]=true;changed=true;}});
        const cloudStreak={count:pr.data?pr.data.streak_count:0,last:pr.data?pr.data.last_active:null};
        const merged=mergeStreak(state.streak,cloudStreak);
        if(merged.count!==state.streak.count||merged.last!==state.streak.last){state.streak=merged;changed=true;}
        if(changed){save();emit();}
        // push: whatever the cloud is missing (safe to repeat — it's a union)
        const missing=Object.keys(state.cleared).filter(key=>!inCloud.has(key));
        if(missing.length){
          const rows=missing.map(key=>{
            const [book_id,series_n,chapter_id]=key.split("|");
            const at=state.cleared[key];
            return {user_id:uid,book_id,series_n:Number(series_n),chapter_id,game_cleared:true,cleared_at:typeof at==="string"?at:null};
          });
          const {error}=await sb.from("chapter_progress").upsert(rows,{onConflict:"user_id,book_id,series_n,chapter_id"});
          if(error)throw error;
        }
        if(merged.count!==cloudStreak.count||merged.last!==cloudStreak.last){
          const {error}=await sb.from("profiles").update({streak_count:merged.count,last_active:merged.last}).eq("id",uid);
          if(error)throw error;
        }
        setStatus("synced");
        return true;
      }catch(e){
        console.warn("[devworlds] sync failed — staying local for now",e);
        setStatus("offline");
        return false;
      }finally{syncing=null;}
    })();
    return syncing;
  }

  /* ---------- public interface ---------- */
  return {
    // call once at startup, after the content is defined.
    // legacyIds maps Phase-1 keys ("backend|1|3") to permanent ones ("backend|1|handshake-bridge").
    init({legacyIds}={}){
      if(legacy&&legacyIds){
        const moved={};
        Object.keys(state.cleared).forEach(key=>{moved[legacyIds[key]||key]=state.cleared[key];});
        state.cleared=moved;legacy=false;save();
      }
      connect();
      if(!sb)return;
      sb.auth.onAuthStateChange((event,session)=>{
        const next=session&&session.user?toUser(session.user):null;
        const prevId=user&&user.id;
        user=next;
        if(next&&next.id!==prevId){
          const justSignedIn=read(JUST_SIGNED_IN)==="1";write(JUST_SIGNED_IN,null);
          status="syncing";
          setTimeout(adopt,0); // don't call Supabase inside this callback
          emitAuth({justSignedIn});
        }else if(!next&&prevId){
          forgetLocal();status="guest";emit();emitAuth({});
        }else if(!next&&event==="INITIAL_SESSION"){
          write(JUST_SIGNED_IN,null); // came back without signing in (cancelled)
        }
      });
      document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")sync();});
      window.addEventListener("online",()=>sync());
    },

    // --- identity ---
    getUser(){return user;},                 // {id,email,name,avatar} | null
    getSyncStatus(){return status;},         // unavailable | guest | syncing | synced | offline
    // leaves the page for Google; returns false if sign-in isn't reachable right now
    async signInWithGoogle(){
      if(!sb)return false;
      try{
        write(JUST_SIGNED_IN,"1");
        const {error}=await sb.auth.signInWithOAuth({provider:"google",options:{redirectTo:location.origin+location.pathname}});
        if(error)throw error;
        return true;
      }catch(e){write(JUST_SIGNED_IN,null);console.warn(e);return false;}
    },
    // signs out this device only; its copy of progress is cleared (it's safe in the cloud)
    async signOut(){
      if(sb){try{await sb.auth.signOut({scope:"local"});}catch(e){}}
      user=null;forgetLocal();status=sb?"guest":"unavailable";emit();emitAuth({});
    },
    // permanently deletes the account + all progress (DB function delete_my_account)
    async deleteAccount(){
      if(!sb||!user)return false;
      try{
        const {error}=await sb.rpc("delete_my_account");
        if(error)throw error;
      }catch(e){console.warn(e);return false;}
      await this.signOut();
      return true;
    },
    onAuthChange(cb){authCbs.push(cb);},     // cb(user|null, {justSignedIn})
    onChange(cb){changeCbs.push(cb);},       // progress or sync status changed

    // --- progress (works signed-in OR guest) ---
    isCleared, chapterStatus, currentChapter,
    clearedCount, // (book,series,order)
    getProgress(){return JSON.parse(JSON.stringify({cleared:state.cleared,streak:state.streak}));},
    getStreak(){return state.streak;},
    firstClearPending(){return !state.firstClearShown&&!user;},
    markFirstClearShown(){state.firstClearShown=true;save();},
    // mark a chapter's game cleared; returns true if this was a NEW clear
    clearChapter(book,series,ch){
      const was=isCleared(book,series,ch);
      if(!was){state.cleared[k(book,series,ch)]=new Date().toISOString();bumpStreak();}
      save();
      if(!was)sync();
      return !was;
    },
    mergeLocalIntoCloud:sync,
    resetAll(){state=blank();save();emit();}
  };
})();
