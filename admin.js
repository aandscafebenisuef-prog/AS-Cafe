const SUPABASE_URL="https://hxkhhnrorjxrrqxevvcr.supabase.co";
const SUPABASE_KEY=null;
const ADMIN_GATEWAY=SUPABASE_URL+"/functions/v1/admin-gateway";
async function getApiKey(){
  const response=await fetch("app.js?cache="+Date.now(),{cache:"no-store"});
  if(!response.ok)throw new Error("تعذر تحميل إعدادات الاتصال.");
  const source=await response.text();
  const match=source.match(/(?:const|let|var)\s+SUPABASE_KEY\s*=\s*["']([^"']+)["']/);
  if(!match)throw new Error("تعذر العثور على مفتاح الاتصال.");
  return match[1];
}
const ADMIN_TOKEN=(location.hash||"").replace(/^#/,"");
let profile=null,settings=null,currentView="orders",orderMonitorTimer=null,knownOrderIds=null,notificationPermission="default";
const $=s=>document.querySelector(s);
const money=n=>Number(n||0).toFixed(2)+" EGP";
function toast(m){const e=$("#toast");if(!e)return;e.textContent=m;e.classList.add("show");setTimeout(()=>e.classList.remove("show"),2600)}
function label(s){return({new:"جديد 🔔",confirmed:"تم التأكيد",preparing:"قيد التحضير",ready:"جاهز",served:"تم التقديم",completed:"مكتمل",cancelled:"ملغي"})[s]||s}
function fmt(d){return d?new Date(d).toLocaleString("ar-EG",{dateStyle:"short",timeStyle:"short"}):"—"}
function requestOrderNotifications(){
 if(!("Notification" in window)){toast("المتصفح لا يدعم إشعارات الطلبات");return}
 Notification.requestPermission().then(p=>{notificationPermission=p;updateNotificationButton();toast(p==="granted"?"تم تفعيل إشعارات الطلبات":p==="denied"?"الإشعارات مرفوضة من إعدادات المتصفح":"لم يتم تفعيل الإشعارات")}).catch(()=>toast("تعذر تفعيل الإشعارات"));
}
function updateNotificationButton(){
 const b=$("#enableNotifications");if(!b)return;
 if(!("Notification" in window)){b.textContent="الإشعارات غير مدعومة";b.disabled=true;return}
 notificationPermission=Notification.permission;
 b.textContent=notificationPermission==="granted"?"🔔 الإشعارات مفعّلة":notificationPermission==="denied"?"🔕 الإشعارات محظورة":"🔔 تفعيل إشعارات الطلبات";
 b.classList.toggle("notifications-on",notificationPermission==="granted");
}
function announceNewOrder(order){
 const number=order.order_number||"—";
 toast("🔔 وصل طلب جديد #"+number);
 try{if("Notification" in window&&Notification.permission==="granted"){const n=new Notification("طلب جديد — M&H",{body:"وصل طلب جديد رقم #"+number,tag:"mh-order-"+order.id,renotify:false});n.onclick=()=>{window.focus();currentView="orders";renderView();n.close()}}}catch(e){console.warn("Notification unavailable",e)}
 try{const C=window.AudioContext||window.webkitAudioContext;if(C){const ctx=new C(),osc=ctx.createOscillator(),gain=ctx.createGain();osc.type="sine";osc.frequency.value=880;gain.gain.value=.12;osc.connect(gain);gain.connect(ctx.destination);osc.start();osc.stop(ctx.currentTime+.22);osc.onended=()=>ctx.close()}}catch(e){}
}
async function checkForNewOrders(initial=false){
 const r=await db.from("orders").select("id,order_number,created_at,status").order("created_at",{ascending:false}).limit(20);
 if(r.error||!Array.isArray(r.data))return;
 const current=new Set(r.data.map(o=>String(o.id)));
 if(knownOrderIds===null||initial){knownOrderIds=current;return}
 const fresh=r.data.filter(o=>!knownOrderIds.has(String(o.id))).sort((a,b)=>new Date(a.created_at)-new Date(b.created_at));
 knownOrderIds=current;
 if(fresh.length){fresh.forEach(announceNewOrder);if(currentView==="orders")await orders()}
}
function startOrderMonitor(){
 updateNotificationButton();
 if(orderMonitorTimer)clearInterval(orderMonitorTimer);
 checkForNewOrders(true).then(()=>{orderMonitorTimer=setInterval(()=>checkForNewOrders(false),3000)});
}


async function gateway(body){
  if(!ADMIN_TOKEN)return{data:null,error:{message:"رابط الإدارة غير صالح."}};
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),20000);
  try{
    const apiKey=await getApiKey();
    const response=await fetch(ADMIN_GATEWAY,{
      method:"POST",
      headers:{"apikey":apiKey,"Content-Type":"application/json"},
      body:JSON.stringify({...body,token:ADMIN_TOKEN}),
      cache:"no-store",
      signal:controller.signal
    });
    let result=null;
    try{result=await response.json()}catch(_){}
    if(!response.ok)return{data:null,error:{message:result?.error||result?.reason||("تعذر الاتصال بخادم الإدارة ("+response.status+")."),status:response.status}};
    return{data:result?.data??result?.ok??null,error:result?.error?{message:result.error}:null};
  }catch(error){
    const message=error?.name==="AbortError"?"انتهت مهلة الاتصال بخادم الإدارة.":"تعذر الاتصال بخادم الإدارة: "+(error?.message||"خطأ غير معروف.");
    return{data:null,error:{message}};
  }finally{
    clearTimeout(timer);
  }
}

class AdminQuery{
  constructor(table){this.body={table,action:"select",columns:"*",filters:[],orders:[]}}
  select(columns="*"){this.body.action="select";this.body.columns=columns;return this}
  insert(data){this.body.action="insert";this.body.data=data;return this}
  update(data){this.body.action="update";this.body.data=data;return this}
  upsert(data,options={}){this.body.action="upsert";this.body.data=data;this.body.options=options;return this}
  delete(){this.body.action="delete";return this}
  eq(column,value){this.body.filters.push({op:"eq",column,value});return this}
  neq(column,value){this.body.filters.push({op:"neq",column,value});return this}
  gte(column,value){this.body.filters.push({op:"gte",column,value});return this}
  lte(column,value){this.body.filters.push({op:"lte",column,value});return this}
  ilike(column,value){this.body.filters.push({op:"ilike",column,value});return this}
  is(column,value){this.body.filters.push({op:"is",column,value});return this}
  in(column,value){this.body.filters.push({op:"in",column,value});return this}
  order(column,opts={}){this.body.orders.push({column,ascending:opts.ascending!==false});return this}
  limit(n){this.body.limit=n;return this}
  maybeSingle(){this.body.maybeSingle=true;return this}
  then(resolve,reject){return gateway(this.body).then(resolve,reject)}
  catch(reject){return gateway(this.body).catch(reject)}
}
const db={
  from(table){return new AdminQuery(table)},
  channel(){return{on(){return this},subscribe(){return this},unsubscribe(){return Promise.resolve()}}},
  functions:{invoke:async(name,opts)=>({data:null,error:{message:"هذه العملية غير متاحة في نظام الإدارة الجديد"}})}
};

function showMessage(title,text){
  $("#loginView").classList.remove("hidden");$("#appView").classList.add("hidden");
  $("#loginTitle").textContent=title;$("#loginText").textContent=text;
}
async function boot(){
  try{
    if(!ADMIN_TOKEN){
      showMessage("رابط الإدارة غير صالح","يجب فتح صفحة الإدارة باستخدام رابط المدير الخاص.");
      return;
    }
    await enter();
  }catch(error){
    showMessage("تعذر تشغيل لوحة الإدارة","حدث خطأ أثناء تشغيل الصفحة: "+(error?.message||"خطأ غير معروف."));
  }
}
async function enter(){
  const r=await db.from("staff_profiles").select("*").eq("active",true).eq("role","owner").order("created_at",{ascending:true}).limit(1).maybeSingle();
  profile=r.data||{user_id:null,full_name:"مدير M&H",role:"owner",active:true};
  if(r.error){
    showMessage("تعذر فتح لوحة الإدارة",r.error.message||"تعذر التحقق من صلاحية الدخول. حاول تحديث الصفحة.");
    return;
  }
  const s=await db.from("cafe_settings").select("*").limit(1).maybeSingle();
  if(s.error){
    showMessage("تعذر تحميل إعدادات الإدارة",s.error.message||"تعذر الاتصال بقاعدة البيانات.");
    return;
  }
  settings=s.data||null;
  $("#staffName").textContent=profile.full_name||"مدير M&H";
  $("#roleName").textContent="OWNER";
  $("#loginView").classList.add("hidden");$("#appView").classList.remove("hidden");renderView();startOrderMonitor();
}
async function renderView(){
  const t={orders:"الطلبات",products:"المنتجات",categories:"الأقسام",tables:"الطاولات",reports:"التقارير",settings:"الإعدادات"};
  $("#viewTitle").textContent=t[currentView]||"الإدارة";
  document.querySelectorAll("[data-view]").forEach(b=>b.classList.toggle("active",b.dataset.view===currentView));
  if(currentView==="orders")return orders();
  if(currentView==="products")return products();
  if(currentView==="categories")return categories();
  if(currentView==="tables")return tables();
  if(currentView==="reports")return reports();
  return settingsView();
}
async function orders(){
 const r=await db.from("orders").select("*,cafe_tables(table_number)").order("created_at",{ascending:false}).limit(1000);
 if(r.error)return $("#view").innerHTML='<div class="notice">تعذر تحميل الطلبات: '+(r.error.message||"")+"</div>";
 const rows=r.data||[],orderIds=rows.map(o=>o.id).filter(Boolean);let items=[],mods=[];
 if(orderIds.length){
  const ir=await db.from("order_items").select("id,order_id,product_name,unit_price,quantity,line_total,notes,created_at").in("order_id",orderIds).order("created_at",{ascending:true});
  if(ir.error)return $("#view").innerHTML='<div class="notice">تعذر تحميل تفاصيل المنتجات: '+ir.error.message+"</div>";
  items=ir.data||[];const itemIds=items.map(i=>i.id).filter(Boolean);
  if(itemIds.length){const mr=await db.from("order_item_modifiers").select("order_item_id,modifier_name,price_delta").in("order_item_id",itemIds);if(mr.error)return $("#view").innerHTML='<div class="notice">تعذر تحميل إضافات المنتجات: '+mr.error.message+"</div>";mods=mr.data||[]}
 }
 const byOrder=new Map();items.forEach(i=>{if(!byOrder.has(i.order_id))byOrder.set(i.order_id,[]);byOrder.get(i.order_id).push(i)});
 const modsByItem=new Map();mods.forEach(m=>{if(!modsByItem.has(m.order_item_id))modsByItem.set(m.order_item_id,[]);modsByItem.get(m.order_item_id).push(m)});
 const open=rows.filter(x=>x.status!=="completed"&&x.status!=="cancelled");
 const todayLocal=dateInputValue(new Date());
 const savedFrom=localStorage.getItem("as_cafe_sales_from")||todayLocal;
 const savedTo=localStorage.getItem("as_cafe_sales_to")||todayLocal;
 const periodResult=await db.from("orders").select("id,status").gte("business_date",savedFrom).lte("business_date",savedTo).neq("status","cancelled").limit(10000);
 const salesResult=await db.from("orders").select("total").eq("status","completed").gte("business_date",savedFrom).lte("business_date",savedTo).limit(10000);
 const periodCount=periodResult.error?null:(periodResult.data||[]).length;
 const rev=salesResult.error?null:(salesResult.data||[]).reduce((sum,order)=>sum+Number(order.total||0),0);
 const salesDisplay=rev===null?"تعذر الحساب":money(rev);
 let html='<div class="accounting-period"><strong>📊 مدة المحاسبة</strong><label>من <input type="date" id="salesFrom" value="'+savedFrom+'"></label><label>إلى <input type="date" id="salesTo" value="'+savedTo+'"></label><button class="primary-btn" id="applySalesPeriod">حساب</button><span class="period-count">'+inPeriod.length+' طلب داخل الفترة</span></div><div class="stats"><div class="stat"><small>إجمالي الطلبات</small><b>'+rows.length+'</b></div><div class="stat"><small>طلبات مفتوحة</small><b>'+open.length+'</b></div><div class="stat"><small>جاهزة</small><b>'+rows.filter(x=>x.status==="ready").length+'</b></div><div class="stat"><small>إجمالي المبيعات المكتملة للفترة</small><b>'+salesDisplay+'</b></div></div>'+(salesResult.error?'<div class="notice">تعذر حساب إجمالي المبيعات: '+String(salesResult.error.message||'خطأ غير معروف')+'</div>':'')+'<div class="toolbar"><button class="danger-btn" id="clearOrderHistory">🗑 مسح سجل الطلبات بالكامل</button></div><div class="orders">';
 html+=rows.length?rows.map(o=>{
  const orderItems=byOrder.get(o.id)||[];
  const itemsHtml=orderItems.length?orderItems.map(i=>{
   const itemMods=(modsByItem.get(i.id)||[]).map(m=>'<span class="invoice-mod">'+String(m.modifier_name||"")+(Number(m.price_delta)?' · +'+money(m.price_delta):"")+"</span>").join("");
   const note=i.notes?'<div class="invoice-note">ملاحظة: '+String(i.notes)+"</div>":"";
   return '<div class="item-row invoice-item"><div><strong>'+Number(i.quantity||0)+" × "+String(i.product_name||"منتج")+'</strong><div class="invoice-sub">'+money(i.unit_price)+" للوحدة "+itemMods+"</div>"+note+'</div><b>'+money(i.line_total)+"</b></div>";
  }).join(""):'<div class="invoice-note">لا توجد تفاصيل منتجات محفوظة لهذا الطلب.</div>';
  const opts=["new","confirmed","preparing","ready","served","completed","cancelled"].map(s=>'<option value="'+s+'" '+(s===o.status?"selected":"")+'>'+label(s)+"</option>").join("");
  return '<article class="order-card"><div class="order-top"><div><div class="order-no">#'+o.order_number+'</div><span class="table-tag">طاولة '+(o.cafe_tables?o.cafe_tables.table_number:"—")+'</span></div><span class="price">'+money(o.total)+'</span></div><div class="order-meta"><span>📅 '+fmt(o.created_at)+'</span><span>🕐 '+(o.created_at?new Date(o.created_at).toLocaleTimeString("ar-EG",{hour:"2-digit",minute:"2-digit"}):"—")+'</span><span>👤 الزبون: '+(o.customer_name||"—")+(o.customer_phone?" · "+o.customer_phone:"")+'</span></div><div class="items"><div class="invoice-title">تفاصيل الفاتورة</div>'+itemsHtml+'<div class="invoice-totals"><div><span>المجموع الفرعي</span><b>'+money(o.subtotal)+'</b></div><div><span>الضريبة ('+Number(o.tax_percent||0)+"%)</span><b>"+money(o.tax_amount)+'</b></div><div><span>الخدمة ('+Number(o.service_percent||0)+"%)</span><b>"+money(o.service_amount)+'</b></div><div class="invoice-total"><span>الإجمالي</span><strong>'+money(o.total)+'</strong></div></div>'+(o.customer_note?'<div class="invoice-note order-note">ملاحظة الطلب: '+o.customer_note+"</div>":"")+'</div><div class="status-row"><select class="status-select" data-status="'+o.id+'">'+opts+'</select><select class="eta-select" data-eta="'+o.id+'"><option value="">بدون وقت تقديري</option><option value="15">بعد 15 دقيقة</option><option value="20">بعد 20 دقيقة</option><option value="30">بعد 30 دقيقة</option><option value="45">بعد 45 دقيقة</option><option value="60">بعد ساعة</option><option value="90">بعد ساعة ونصف</option><option value="120">بعد ساعتين</option></select></div><div class="eta-line">'+(o.estimated_ready_at?"موعد متوقع: <b>"+fmt(o.estimated_ready_at)+"</b>":"يمكن ترك الوقت فارغًا.")+"</div></article>";
 }).join(""):'<div class="notice">لا توجد طلبات حتى الآن.</div>';
 $("#view").innerHTML=html+"</div>";
 const applyPeriod=()=>{const a=$("#salesFrom").value,b=$("#salesTo").value;if(!a||!b)return toast("اختار تاريخ البداية والنهاية");if(a>b)return toast("تاريخ البداية يجب أن يكون قبل تاريخ النهاية");localStorage.setItem("as_cafe_sales_from",a);localStorage.setItem("as_cafe_sales_to",b);orders()};
 $("#applySalesPeriod").onclick=applyPeriod;

 document.querySelector("#clearOrderHistory").onclick=async()=>{if(!confirm("سيتم حذف سجل الطلبات فقط. لن يتم حذف المنتجات أو الأقسام أو الطاولات أو الإضافات أو إعدادات الكافيه. هل أنت متأكد؟"))return;const d=await db.from("orders").delete().neq("id","00000000-0000-0000-0000-000000000000");if(d.error)return toast("تعذر مسح سجل الطلبات: "+d.error.message);toast("تم مسح سجل الطلبات فقط");orders()};document.querySelectorAll("[data-status]").forEach(s=>s.onchange=async()=>{const rr=await db.from("orders").update({status:s.value,updated_at:new Date().toISOString()}).eq("id",s.dataset.status);if(rr.error)toast("تعذر تحديث الحالة: "+rr.error.message);else orders()});
 document.querySelectorAll("[data-eta]").forEach(s=>{const o=rows.find(x=>x.id===s.dataset.eta);if(o?.estimated_ready_at){const diff=Math.round((new Date(o.estimated_ready_at)-Date.now())/60000);const m=[15,20,30,45,60,90,120].find(n=>Math.abs(n-diff)<=2);if(m)s.value=String(m)}s.onchange=async()=>{const iso=s.value?new Date(Date.now()+Number(s.value)*60000).toISOString():null;const rr=await db.from("orders").update({estimated_ready_at:iso,updated_at:new Date().toISOString()}).eq("id",s.dataset.eta);if(rr.error)toast("تعذر حفظ الموعد");else orders()}});
}
async function products(){
 const r=await Promise.all([db.from("products").select("*,categories(name)").order("sort_order"),db.from("categories").select("id,name").eq("active",true).order("sort_order")]),rows=r[0].data||[],cats=r[1].data||[];
 let html='<div class="toolbar"><button class="primary-btn" id="newProduct">+ إضافة منتج</button><input id="productSearch" placeholder="بحث…"></div><div class="table-wrap"><table class="data-table"><thead><tr><th>المنتج</th><th>القسم</th><th>السعر</th><th>الحالة</th><th>الملاحظات</th><th>إجراءات</th></tr></thead><tbody>';
 html+=rows.map(x=>'<tr><td>'+x.name+'</td><td>'+(x.categories?x.categories.name:"—")+'</td><td class="price">'+money(x.price)+'</td><td>'+(x.active?"نشط":"مخفي")+'</td><td>'+(x.notes_enabled?"مفعلة":"مقفولة")+'</td><td><button class="btn-small" data-edit-product="'+x.id+'">تعديل</button> <button class="btn-small" data-toggle="'+x.id+'" data-active="'+x.active+'">'+(x.active?"إخفاء":"تفعيل")+'</button> <button class="btn-small" data-notes-toggle="'+x.id+'" data-notes-enabled="'+x.notes_enabled+'">'+(x.notes_enabled?"إيقاف الملاحظات":"تفعيل الملاحظات")+"</button></td></tr>").join("")+"</tbody></table></div>";
 $("#view").innerHTML=html;$("#newProduct").onclick=()=>productForm(cats);$("#productSearch").oninput=e=>document.querySelectorAll("tbody tr").forEach(r=>r.style.display=r.textContent.includes(e.target.value)?"":"none");document.querySelectorAll("[data-edit-product]").forEach(b=>b.onclick=()=>productForm(cats,rows.find(x=>x.id===b.dataset.editProduct)));document.querySelectorAll("[data-toggle]").forEach(b=>b.onclick=async()=>{const r=await db.from("products").update({active:b.dataset.active!=="true",updated_at:new Date().toISOString()}).eq("id",b.dataset.toggle);if(r.error)return toast("تعذر تغيير حالة المنتج");products()});document.querySelectorAll("[data-notes-toggle]").forEach(b=>b.onclick=async()=>{const r=await db.from("products").update({notes_enabled:b.dataset.notesEnabled!=="true",updated_at:new Date().toISOString()}).eq("id",b.dataset.notesToggle);if(r.error)return toast("تعذر تغيير إعداد الملاحظات");products()});
}
function productForm(cats,item){
  const opts=cats.map(function(c){return "<option value=\"" + c.id + "\" " + (item&&item.category_id===c.id?"selected":"") + ">" + c.name + "</option>";}).join("");
  const currentImage=item&&item.image_url?item.image_url:"";
  $("#view").innerHTML='<div class="form-card"><div class="notice">'+(item?"تعديل بيانات المنتج.":"إضافة منتج جديد للمنيو.")+'</div><form id="pf" class="form-grid"><label>اسم المنتج<input name="name" value="'+(item?item.name:"")+'" required></label><label>السعر<input name="price" type="number" step=".01" value="'+(item?item.price:"")+'" required></label><label>القسم<select name="category_id">'+opts+'</select></label><label>صورة المنتج<input name="image" type="file" accept="image/jpeg,image/png,image/webp,image/gif"><small style="color:var(--muted);display:block;margin-top:6px">رفع مباشر · JPG / PNG / WEBP / GIF · حتى 5MB</small>'+(currentImage?'<img id="productImagePreview" src="'+currentImage+'" style="width:100px;height:100px;object-fit:cover;border-radius:12px;margin-top:10px;border:1px solid var(--line)">':'<img id="productImagePreview" class="hidden" style="width:100px;height:100px;object-fit:cover;border-radius:12px;margin-top:10px;border:1px solid var(--line)">')+'</label><label>الوصف<input name="description" value="'+(item&&item.description||"")+'"></label><div><button class="primary-btn">'+(item?"حفظ التعديلات":"حفظ المنتج")+'</button> <button type="button" class="secondary-btn" id="cancelProduct">إلغاء</button></div></form></div>';
  $("#cancelProduct").onclick=products;
  const imageInput=document.querySelector('#pf input[name="image"]'), preview=$("#productImagePreview");
  imageInput.onchange=()=>{const file=imageInput.files&&imageInput.files[0];if(!file)return;if(file.size>5242880){imageInput.value="";return toast("حجم الصورة يجب ألا يتجاوز 5 ميجابايت");}if(!/^image\/(jpeg|png|webp|gif)$/.test(file.type)){imageInput.value="";return toast("نوع الصورة غير مدعوم");}preview.src=URL.createObjectURL(file);preview.classList.remove("hidden")};
  $("#pf").onsubmit=async e=>{
    e.preventDefault();
    const f=new FormData(e.target),id=item?.id||crypto.randomUUID();
    const data={name:f.get("name"),price:Number(f.get("price")),category_id:f.get("category_id")||null,description:f.get("description")||null};
    const file=imageInput.files&&imageInput.files[0];
    let imageUrl=item?.image_url||null;
    if(file){
      const base64=await new Promise((resolve,reject)=>{const rd=new FileReader();rd.onload=()=>resolve(rd.result);rd.onerror=reject;rd.readAsDataURL(file)});
      const up=await gateway({action:"upload_product_image",data:{productId:id,base64,contentType:file.type}});
      if(up.error)return toast("تعذر رفع الصورة: "+up.error.message);
      imageUrl=up.data?.publicUrl||null;
    }
    data.image_url=imageUrl;
    const r=item?await db.from("products").update({...data,updated_at:new Date().toISOString()}).eq("id",id):await db.from("products").insert({id,...data,active:true,notes_enabled:false});
    if(r.error)return toast("تعذر حفظ المنتج: "+r.error.message);
    toast(item?"تم تعديل المنتج":"تمت إضافة المنتج");products()
  };
}
async function categories(){const r=await db.from("categories").select("*").order("sort_order"),rows=r.data||[];$("#view").innerHTML='<div class="toolbar"><button class="primary-btn" id="newCat">+ إضافة قسم</button></div><div class="table-wrap"><table class="data-table"><thead><tr><th>القسم</th><th>الاسم الإنجليزي</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>'+rows.map(x=>"<tr><td>"+(x.icon||"•")+" "+x.name+"</td><td>"+(x.name_en||"—")+"</td><td>"+(x.active?"نشط":"مخفي")+'</td><td><button class="btn-small" data-edit-cat="'+x.id+'">تعديل</button></td></tr>').join("")+"</tbody></table></div>";$("#newCat").onclick=()=>categoryForm();document.querySelectorAll("[data-edit-cat]").forEach(b=>b.onclick=()=>categoryForm(rows.find(x=>x.id===b.dataset.editCat)))}
function categoryForm(item){$("#view").innerHTML='<div class="form-card"><div class="notice">'+(item?"تعديل بيانات القسم.":"إضافة قسم جديد.")+'</div><form id="cf" class="form-grid"><label>اسم القسم<input name="name" value="'+(item?item.name:"")+'" required></label><label>الاسم الإنجليزي<input name="name_en" value="'+(item&&item.name_en||"")+'"></label><label>الأيقونة<input name="icon" value="'+(item&&item.icon||"")+'"></label><div><button class="primary-btn">'+(item?"حفظ التعديلات":"حفظ القسم")+'</button> <button type="button" class="secondary-btn" id="cancelCat">إلغاء</button></div></form></div>';$("#cancelCat").onclick=categories;$("#cf").onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target),data={name:f.get("name"),name_en:f.get("name_en")||null,icon:f.get("icon")||null};const r=item?await db.from("categories").update(data).eq("id",item.id):await db.from("categories").insert({...data,active:true});if(r.error)return toast("تعذر حفظ القسم: "+r.error.message);toast(item?"تم تعديل القسم":"تمت إضافة القسم");categories()}}
async function tables(){const r=await db.from("cafe_tables").select("*").order("table_number",{ascending:true}),rows=(r.data||[]).slice().sort((a,b)=>{const an=Number(a.table_number),bn=Number(b.table_number);return Number.isFinite(an)&&Number.isFinite(bn)?an-bn:String(a.table_number||"").localeCompare(String(b.table_number||""),"ar",{numeric:true})}),active=rows.filter(x=>x.active).length;let html='<div class="stats"><div class="stat"><small>إجمالي الطاولات</small><b>'+rows.length+'</b></div><div class="stat"><small>الطاولات النشطة</small><b>'+active+'</b></div></div><div class="toolbar"><button class="primary-btn" id="addTable">+ إضافة طاولة</button></div><div class="table-wrap"><table class="data-table"><thead><tr><th>رقم الطاولة</th><th>الحالة</th><th></th></tr></thead><tbody>'+rows.map(x=>'<tr><td>طاولة '+x.table_number+"</td><td>"+(x.active?"نشطة":"موقوفة")+'</td><td><button class="btn-small" data-table-toggle="'+x.id+'" data-active="'+x.active+'">'+(x.active?"إيقاف":"تفعيل")+"</button></td></tr>").join("")+"</tbody></table></div>";$("#view").innerHTML=html;$("#addTable").onclick=async()=>{const number=prompt("رقم الطاولة:");if(!number)return;const r=await db.from("cafe_tables").insert({table_number:String(number),active:true});if(r.error)toast("رقم الطاولة موجود بالفعل أو غير صالح");else tables()};document.querySelectorAll("[data-table-toggle]").forEach(b=>b.onclick=async()=>{const r=await db.from("cafe_tables").update({active:b.dataset.active!=="true"}).eq("id",b.dataset.tableToggle);if(r.error)toast("تعذر تغيير حالة الطاولة");else tables()})}

function dateInputValue(d){const x=new Date(d.getTime()-d.getTimezoneOffset()*60000);return x.toISOString().slice(0,10)}
function escapeReport(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
async function reports(){
 const today=new Date(),defaultFrom=new Date(today);defaultFrom.setDate(defaultFrom.getDate()-29);
 const savedFrom=localStorage.getItem("mh_reports_from")||dateInputValue(defaultFrom);
 const savedTo=localStorage.getItem("mh_reports_to")||dateInputValue(today);
 const view=$("#view");
 view.innerHTML='<div class="report-filter"><label>من تاريخ <input type="date" id="reportFrom" value="'+savedFrom+'"></label><label>إلى تاريخ <input type="date" id="reportTo" value="'+savedTo+'"></label><button class="primary-btn" id="applyReports">تطبيق</button><button class="secondary-btn report-export" id="exportReports">تحميل التقرير PDF</button></div><div class="notice" id="reportNotice">جاري تحميل التقارير...</div>';
 const load=async()=>{
  const from=$("#reportFrom").value,to=$("#reportTo").value;
  if(!from||!to)return toast("اختار تاريخ البداية والنهاية");
  if(from>to)return toast("تاريخ البداية يجب أن يكون قبل تاريخ النهاية");
  localStorage.setItem("mh_reports_from",from);localStorage.setItem("mh_reports_to",to);
  const startDate=new Date(from+"T00:00:00").toISOString(),endDate=new Date(to+"T23:59:59.999").toISOString();
  view.querySelector("#reportNotice").textContent="جاري تحميل التقارير...";
  const r=await db.from("orders").select("id,order_number,status,total,created_at,business_date").gte("created_at",startDate).lte("created_at",endDate).order("created_at",{ascending:true}).limit(5000);
  if(r.error){view.querySelector("#reportNotice").textContent="تعذر تحميل التقارير: "+r.error.message;return}
  const all=r.data||[],completed=all.filter(o=>o.status==="completed");
  const totalSales=completed.reduce((s,o)=>s+Number(o.total||0),0),avg=completed.length?totalSales/completed.length:0;
  const completedIds=completed.map(o=>o.id);let items=[];
  if(completedIds.length){
   const ir=await db.from("order_items").select("order_id,product_name,quantity,line_total").in("order_id",completedIds).limit(10000);
   if(ir.error){view.querySelector("#reportNotice").textContent="تعذر تحميل تفاصيل المنتجات: "+ir.error.message;return}
   items=ir.data||[];
  }
  const daily=new Map();
  completed.forEach(o=>{const day=o.business_date||String(o.created_at||"").slice(0,10);daily.set(day,(daily.get(day)||0)+Number(o.total||0))});
  const dailyRows=[...daily.entries()].sort((a,b)=>a[0].localeCompare(b[0]));
  const statuses=["new","confirmed","preparing","ready","served","completed","cancelled"];
  const statusLabels={new:"جديد",confirmed:"تم التأكيد",preparing:"قيد التحضير",ready:"جاهز",served:"تم التقديم",completed:"مكتمل",cancelled:"ملغي"};
  const products=new Map();
  items.forEach(i=>{const name=i.product_name||"منتج",old=products.get(name)||{name,units:0,sales:0};old.units+=Number(i.quantity||0);old.sales+=Number(i.line_total||0);products.set(name,old)});
  const top=[...products.values()].sort((a,b)=>b.units-a.units||b.sales-a.sales).slice(0,5);
  const completedCount=completed.length,currency=settings?.currency||"EGP";
  const fmtMoney=n=>Number(n||0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})+" "+currency;
  let html='<div class="stats report-stats"><div class="stat"><small>إجمالي المبيعات المكتملة</small><b>'+fmtMoney(totalSales)+'</b></div><div class="stat"><small>الطلبات المكتملة</small><b>'+completedCount+'</b></div><div class="stat"><small>متوسط قيمة الطلب</small><b>'+fmtMoney(avg)+'</b></div><div class="stat"><small>إجمالي الطلبات خلال الفترة</small><b>'+all.length+'</b></div></div>';
  html+='<section class="report-panel"><h3>المبيعات اليومية</h3><div class="report-bars">'+(dailyRows.length?dailyRows.map(([day,value])=>'<div class="report-bar-row"><span>'+escapeReport(day)+'</span><div class="report-bar-track"><i style="width:'+Math.max(1,value/Math.max(1,...dailyRows.map(x=>x[1]))*100)+'%"></i></div><b>'+fmtMoney(value)+'</b></div>').join(""):'<div class="notice">لا توجد مبيعات مكتملة في الفترة المحددة.</div>')+'</div></section>';
  html+='<section class="report-panel"><h3>حالات الطلبات</h3><div class="report-status-grid">'+statuses.map(s=>'<div><span>'+statusLabels[s]+'</span><b>'+all.filter(o=>o.status===s).length+'</b></div>').join("")+'</div></section>';
  html+='<section class="report-panel"><h3>أكثر 5 منتجات مبيعًا</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>المنتج</th><th>الكمية المباعة</th><th>قيمة المبيعات</th></tr></thead><tbody>'+(top.length?top.map(p=>'<tr><td>'+escapeReport(p.name)+'</td><td>'+p.units+'</td><td class="price">'+fmtMoney(p.sales)+'</td></tr>').join(""):'<tr><td colspan="3">لا توجد منتجات مباعة في الفترة.</td></tr>')+'</tbody></table></div></section>';
  view.innerHTML='<div class="report-filter"><label>من تاريخ <input type="date" id="reportFrom" value="'+from+'"></label><label>إلى تاريخ <input type="date" id="reportTo" value="'+to+'"></label><button class="primary-btn" id="applyReports">تطبيق</button><button class="secondary-btn report-export" id="exportReports">تحميل التقرير PDF</button></div>'+html;
  view.querySelector("#applyReports").onclick=load;
  view.querySelector("#exportReports").onclick=()=>{
   const printWindow=window.open("","_blank");
   if(!printWindow){toast("اسمح بفتح النوافذ المنبثقة لتحميل التقرير");return}
   const generatedAt=new Date().toLocaleString("ar-EG");
   const dailyTable=dailyRows.length?dailyRows.map(([day,value])=>'<tr><td>'+escapeReport(day)+'</td><td>'+fmtMoney(value)+'</td></tr>').join(""):'<tr><td colspan="2">لا توجد مبيعات مكتملة في الفترة</td></tr>';
   const statusTable=statuses.map(s=>'<tr><td>'+statusLabels[s]+'</td><td>'+all.filter(o=>o.status===s).length+'</td></tr>').join("");
   const productTable=top.length?top.map(p=>'<tr><td>'+escapeReport(p.name)+'</td><td>'+p.units+'</td><td>'+fmtMoney(p.sales)+'</td></tr>').join(""):'<tr><td colspan="3">لا توجد منتجات مباعة في الفترة</td></tr>';
   const reportHtml='<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>M&H - تقرير الإدارة</title><link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800&display=swap" rel="stylesheet"><style>*{box-sizing:border-box}body{margin:0;background:#eef1f5;color:#263445;font-family:Cairo,Arial,sans-serif;font-size:12px}.sheet{max-width:900px;margin:24px auto;background:#fff;padding:34px 38px;box-shadow:0 8px 30px #18283a18}.hero{background:linear-gradient(120deg,#1d3045,#304b63);color:#fff;padding:25px 28px;border-radius:14px;position:relative;overflow:hidden}.hero:after{content:"";position:absolute;left:-35px;top:-65px;width:190px;height:190px;border:1px solid #d6a84f66;border-radius:50%;box-shadow:0 0 0 18px #ffffff08,0 0 0 38px #ffffff06}.brand{font-size:25px;font-weight:800;letter-spacing:1px}.brand span{color:#e0b65e}.eyebrow{color:#e4c77f;font-size:10px;letter-spacing:2px;font-weight:700}.hero h1{font-size:22px;margin:12px 0 4px}.period{color:#e9edf2;font-size:11px}.meta{display:flex;justify-content:space-between;gap:12px;margin-top:18px;padding-top:12px;border-top:1px solid #ffffff30;color:#e4eaf0;font-size:10px}.section{margin-top:25px;break-inside:avoid}.section-title{display:flex;align-items:center;gap:10px;margin:0 0 12px;font-size:15px;font-weight:800;color:#24384d}.section-title:before{content:"";width:4px;height:20px;border-radius:4px;background:#d6a84f}.cards{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}.metric{border:1px solid #e5e9ef;border-radius:10px;padding:14px 12px;background:linear-gradient(145deg,#fff,#f8f9fb)}.metric small{display:block;color:#718096;font-size:10px;margin-bottom:7px}.metric strong{font-size:15px;color:#24384d;display:block;direction:ltr;text-align:right}.metric:first-child{border-top:3px solid #d6a84f}table{width:100%;border-collapse:collapse;border:1px solid #e4e8ee;border-radius:8px;overflow:hidden}thead{display:table-header-group}th{background:#263b51;color:#fff;font-weight:700}th,td{padding:10px 12px;text-align:right;border-bottom:1px solid #e8ecf1}tbody tr:nth-child(even){background:#f6f8fa}tbody tr:last-child td{border-bottom:0}td:last-child,th:last-child{text-align:center}.two-col{display:grid;grid-template-columns:1fr 1fr;gap:18px}.foot{margin-top:30px;padding-top:12px;border-top:1px solid #e5e9ef;display:flex;justify-content:space-between;color:#7b8794;font-size:9px}.gold{color:#b58a36;font-weight:700}.note{margin-top:12px;color:#7b8794;font-size:9px}@page{size:A4;margin:12mm}@media print{body{background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}.sheet{max-width:none;margin:0;padding:0;box-shadow:none}.hero{border-radius:10px}.section{break-inside:avoid}.metric,table{break-inside:avoid}.foot{position:relative}}@media(max-width:650px){.sheet{padding:20px}.cards{grid-template-columns:repeat(2,1fr)}.two-col{grid-template-columns:1fr}.meta{flex-direction:column}}</style></head><body><main class="sheet"><header class="hero"><div class="brand">M<span>&</span>H</div><div class="eyebrow">CAFÉ · MANAGEMENT REPORT</div><h1>تقرير الأداء والمبيعات</h1><div class="period">الفترة من '+escapeReport(from)+' إلى '+escapeReport(to)+'</div><div class="meta"><span>تاريخ الإصدار: '+escapeReport(generatedAt)+'</span><span>تقرير إداري · سري</span></div></header><section class="section"><h2 class="section-title">الملخص التنفيذي</h2><div class="cards"><div class="metric"><small>إجمالي المبيعات المكتملة</small><strong>'+fmtMoney(totalSales)+'</strong></div><div class="metric"><small>الطلبات المكتملة</small><strong>'+completedCount+'</strong></div><div class="metric"><small>متوسط قيمة الطلب</small><strong>'+fmtMoney(avg)+'</strong></div><div class="metric"><small>إجمالي الطلبات</small><strong>'+all.length+'</strong></div></div></section><section class="section"><h2 class="section-title">المبيعات اليومية</h2><table><thead><tr><th>التاريخ</th><th>إجمالي المبيعات</th></tr></thead><tbody>'+dailyTable+'</tbody></table></section><div class="two-col"><section class="section"><h2 class="section-title">توزيع حالات الطلبات</h2><table><thead><tr><th>الحالة</th><th>عدد الطلبات</th></tr></thead><tbody>'+statusTable+'</tbody></table></section><section class="section"><h2 class="section-title">أفضل المنتجات مبيعًا</h2><table><thead><tr><th>المنتج</th><th>الكمية</th><th>المبيعات</th></tr></thead><tbody>'+productTable+'</tbody></table></section></div><footer class="foot"><span>M&H CAFÉ · تقرير مولّد آليًا من لوحة الإدارة</span><span class="gold">CONFIDENTIAL · '+escapeReport(from)+' / '+escapeReport(to)+'</span></footer><p class="note">الأرقام المالية في هذا التقرير تحتسب الطلبات المكتملة فقط، وفق بيانات النظام وقت التصدير.</p></main><script>window.addEventListener("load",()=>setTimeout(()=>window.print(),700));<\/script></body></html>';
   printWindow.document.open();printWindow.document.write(reportHtml);printWindow.document.close();
  };
 };
 view.querySelector("#applyReports").onclick=load;
 await load();
}

async function settingsView(){
 if(!settings){const r=await db.from("cafe_settings").select("*").limit(1).maybeSingle();settings=r.data}
 if(!settings)return $("#view").innerHTML='<div class="notice">تعذر تحميل الإعدادات.</div>';
 const waDefaults={order_number:true,customer_name:true,customer_phone:true,table_number:true,items:true,item_prices:true,modifiers:true,item_notes:true,subtotal:true,tax:true,service:true,total:true,order_note:true};
 const waFields={...waDefaults,...(settings.whatsapp_fields||{})};
 const waOptions=[["order_number","رقم الطلب"],["customer_name","اسم العميل"],["customer_phone","رقم العميل"],["table_number","رقم الطاولة"],["items","أسماء المنتجات والكميات"],["item_prices","أسعار المنتجات"],["modifiers","الإضافات"],["item_notes","ملاحظات المنتجات"],["subtotal","المجموع الفرعي"],["tax","الضريبة"],["service","الخدمة"],["total","الإجمالي النهائي"],["order_note","ملاحظة الطلب"]];
 $("#view").innerHTML='<div class="form-card"><h3>إعدادات الفاتورة واستقبال الطلبات</h3><form id="sf" class="form-grid"><label>اسم الكافيه<input name="cafe_name" value="'+(settings.cafe_name||"M&H")+'"></label><label>العملة<input name="currency" value="'+(settings.currency||"EGP")+'"></label><label>الضريبة %<input name="tax_percent" type="number" step=".01" value="'+settings.tax_percent+'"></label><label>الخدمة %<input name="service_percent" type="number" step=".01" value="'+settings.service_percent+'"></label><label>رقم واتساب استقبال الطلبات<input name="whatsapp_number" type="tel" inputmode="tel" placeholder="201xxxxxxxxx" value="'+(settings.whatsapp_number||"201515899765")+'" required><small>اكتب الرقم بكود الدولة، بدون + أو مسافات. مثال: 201515899765</small></label><section class="form-card" style="grid-column:1/-1"><h3>تفاصيل الطلب المرسلة إلى واتساب</h3><p>فعّل التفاصيل التي تريد إرسالها، وأوقف أي تفاصيل لا تريد ظهورها في رسالة واتساب.</p><div class="form-grid">'+waOptions.map(([key,title])=>'<label style="display:flex;align-items:center;gap:10px"><input type="checkbox" name="wa_'+key+'" '+(waFields[key]?'checked':'')+'> '+title+'</label>').join("")+'</div></section><div><button class="primary-btn">حفظ</button></div></form></div>';
 $("#sf").onsubmit=async e=>{
  e.preventDefault();const f=new FormData(e.target),wa=String(f.get("whatsapp_number")||"").replace(/\\D/g,"");
  if(!/^[1-9][0-9]{7,14}$/.test(wa))return toast("رقم واتساب غير صالح؛ استخدم كود الدولة بدون +");
  const whatsapp_fields={};waOptions.forEach(([key])=>{whatsapp_fields[key]=f.get("wa_"+key)==="on"});
  const patch={cafe_name:f.get("cafe_name"),currency:f.get("currency"),tax_percent:Number(f.get("tax_percent")),service_percent:Number(f.get("service_percent")),whatsapp_number:wa,whatsapp_fields,updated_at:new Date().toISOString()};
  const r=await db.from("cafe_settings").update(patch).eq("id",settings.id);
  if(r.error)toast("تعذر الحفظ: "+r.error.message);else{toast("تم حفظ الإعدادات");settings={...settings,...patch}}
 };

}

document.addEventListener("click",event=>{
 const button=event.target.closest("[data-view]");
 if(!button)return;
 event.preventDefault();
 const next=button.dataset.view;
 if(!next||next===currentView)return;
 currentView=next;
 renderView().catch(error=>{
  console.error("M&H navigation error:",error);
  const view=document.querySelector("#view");
  if(view)view.innerHTML='<div class="notice">تعذر فتح القسم: '+String(error?.message||"خطأ غير معروف")+'</div>';
 });
});

boot();
