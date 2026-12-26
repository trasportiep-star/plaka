(function(){"use strict";
var $=function(i){return document.getElementById(i)},r2=function(v){return Math.round((v+Number.EPSILON)*100)/100},P2=function(n){return("0"+n).slice(-2)},tdToday=function(){var d=new Date();return d.getFullYear()+"-"+P2(d.getMonth()+1)+"-"+P2(d.getDate())},itD=function(s){var a=/^(\d{4})-(\d\d)-(\d\d)$/.exec(s||"");return a?a[3]+"/"+a[2]+"/"+a[1]:""},eur=function(v){var p=Math.abs(r2(v)).toFixed(2).split(".");return(v<0?"-":"")+p[0].replace(/\B(?=(\d{3})+(?!\d))/g,".")+","+p[1]+" \u20ac"},numIt=function(v){return String(r2(v)).replace(".",",")};
var n2=function(s){s=String(s||"").replace(/[^\d.,-]/g,"");if(s.indexOf(",")>-1)s=s.replace(/\./g,"").replace(",",".");else if(/^\d{1,3}(\.\d{3})+$/.test(s))s=s.replace(/\./g,"");var v=parseFloat(s);return isFinite(v)?v:0};
var LB={},needLib=function(l){return Promise.all(l.map(function(u){return LB[u]||(LB[u]=new Promise(function(ok,ko){var s=document.createElement("script");s.src=u;s.onload=ok;s.onerror=function(){delete LB[u];ko(new Error("rete"))};document.head.appendChild(s)}))}))},libPdf=function(){return needLib(["vendor/jspdf.umd.min.js"]).then(function(){return needLib(["vendor/jspdf.plugin.autotable.min.js"])})};
var GXP=null,pvGx=function(){return GXP||(GXP=fetch("giornex-192.png").then(function(r){return r.blob()}).then(function(b){return new Promise(function(ok){var f=new FileReader();f.onload=function(){ok(f.result)};f.readAsDataURL(b)})}).catch(function(){return""}))};
var PRO=false,LK="",plPro=function(){return PRO},pvLink=function(){return LK},QV={az:{}},pvPdfMake;
var pvTot=function(x){var imp=0,g={};x.r.forEach(function(r){var v=r2(r.q*r.p*(1-(r.sc||0)/100));imp+=v;g[r.iv]=(g[r.iv]||0)+v});var iva=0,l=[];Object.keys(g).sort(function(a,b){return b-a}).forEach(function(k){var t=r2(g[k]*k/100);iva+=t;if(+k>0)l.push({iv:+k,base:r2(g[k]),t:t})});return{imp:r2(imp),iva:r2(iva),tot:r2(imp+iva),g:l}};
// ---- modelli del preventivo in PDF: tre stili, logo grande, colore preso dal logo, QR per accettare
var PMOD=[["Classico","Pulito e luminoso"],["Deciso","Fascia di colore e totale in vista"],["Elegante","Colonna laterale con il tuo marchio"]],PMCOL=["#0B8378","#1F5FBF","#B3261E","#C2570C","#5B3FA8","#1F2A37"],PMF=null;
function pmHex(h){h=String(h||"").replace("#","");return[0,2,4].map(function(i){return parseInt(h.substr(i,2),16)||0})}
function pmStr(c){return"#"+c.map(function(v){return("0"+Math.max(0,Math.min(255,Math.round(v))).toString(16)).slice(-2)}).join("")}
function pmLum(c){var f=c.map(function(v){v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)});return .2126*f[0]+.7152*f[1]+.0722*f[2]}
function pmDark(c){var k=0;c=c.slice();while(1.05/(pmLum(c)+.05)<5&&k++<40)c=c.map(function(v){return v*.94});return c.map(Math.round)}
function pmMix(c,p){return c.map(function(v){return Math.round(255-(255-v)*p)})}
function pmTrim(cv){var x=cv.getContext("2d"),w=cv.width,h=cv.height,d=x.getImageData(0,0,w,h).data,a=w,b=h,c=-1,e=-1,i,px,py,bin={};
for(py=0;py<h;py++)for(px=0;px<w;px++){i=(py*w+px)*4;if(d[i+3]<20||(d[i]>244&&d[i+1]>244&&d[i+2]>244))continue;if(px<a)a=px;if(px>c)c=px;if(py<b)b=py;if(py>e)e=py;
if(d[i+3]>150){var mx=Math.max(d[i],d[i+1],d[i+2]),mn=Math.min(d[i],d[i+1],d[i+2]);if(mx-mn>50){var k=(d[i]>>5)+","+(d[i+1]>>5)+","+(d[i+2]>>5),o=bin[k]||(bin[k]=[0,0,0,0]);o[0]+=d[i];o[1]+=d[i+1];o[2]+=d[i+2];o[3]++}}}
var col=null,best=0,k2;for(k2 in bin)if(bin[k2][3]>best){best=bin[k2][3];col=bin[k2]}
if(c<0)return{cv:cv,col:null};var W=c-a+1,H=e-b+1,o2=document.createElement("canvas");o2.width=W;o2.height=H;o2.getContext("2d").drawImage(cv,a,b,W,H,0,0,W,H);
return{cv:o2,col:col&&best>W*H*.004?[col[0]/col[3],col[1]/col[3],col[2]/col[3]]:[31,42,55]}}
function pmLogo(u){return new Promise(function(ok){if(!u)return ok(null);var g=new Image();g.onerror=function(){ok(null)};g.onload=function(){try{var c=document.createElement("canvas");c.width=g.naturalWidth;c.height=g.naturalHeight;c.getContext("2d").drawImage(g,0,0);var t=pmTrim(c);ok({url:t.cv.toDataURL("image/png"),w:t.cv.width,h:t.cv.height,col:t.col?pmDark(t.col):null})}catch(e){ok(null)}};g.src=u})}
// logo caricato: tolgo i margini vuoti e tengo piu dettaglio, restando sotto il limite di peso
function pmShrink(g){var k=Math.min(1,2400/g.width,2400/g.height),c=document.createElement("canvas");c.width=Math.max(1,Math.round(g.width*k));c.height=Math.max(1,Math.round(g.height*k));c.getContext("2d").drawImage(g,0,0,c.width,c.height);c=pmTrim(c).cv;
var u="",m=Math.min(1,900/c.width,460/c.height);for(var i=0;i<9;i++){var o=document.createElement("canvas");o.width=Math.max(1,Math.round(c.width*m));o.height=Math.max(1,Math.round(c.height*m));var x=o.getContext("2d");x.imageSmoothingQuality="high";x.drawImage(c,0,0,o.width,o.height);u=o.toDataURL("image/png");if(u.length<=185000)return u;
if(i==1){var im=x.getImageData(0,0,o.width,o.height).data,tr=false;for(var j=3;j<im.length;j+=4)if(im[j]<250){tr=true;break}if(!tr){var q=o.toDataURL("image/jpeg",.88);if(q.length<=185000)return q}}m*=.8}return u}
function pmFonts(){if(!PMF)PMF=Promise.all(["testo","forte","titolo"].map(function(n){return fetch("fonts/pdf-"+n+".ttf").then(function(r){if(!r.ok)throw 0;return r.arrayBuffer()}).then(function(b){var a=new Uint8Array(b),s="";for(var i=0;i<a.length;i+=8192)s+=String.fromCharCode.apply(null,a.subarray(i,i+8192));return btoa(s)})})).catch(function(){PMF=null;return null});return PMF}
function pmQr(t){return needLib(["vendor/qrcode.min.js"]).then(function(){var q=window.qrcode(0,"M");q.addData(t);q.make();return q}).catch(function(){return null})}
function pmDate(d,n){var a=/^(\d{4})-(\d\d)-(\d\d)$/.exec(d||"");if(!a)return"";var x=new Date(+a[1],a[2]-1,+a[3]+(n||0));return x.getDate()+" "+["gennaio","febbraio","marzo","aprile","maggio","giugno","luglio","agosto","settembre","ottobre","novembre","dicembre"][x.getMonth()]+" "+x.getFullYear()}
function pmTxt(s){return String(s==null?"":s).replace(/[\ud800-\udfff\ufe0f\u200d]/g,"").replace(/\t/g," ")}
function pmEur(v){return eur(v).replace(/^(-?)(\d)(\d{3},)/,"$1$2.$3")}
pvPdfMake=async function(x,opt){opt=opt||{};var A=opt.az||QV.az,pro=plPro(),lk=opt.demo?"https://giornex.com":pvLink(x),on=opt.demo||(lk&&x.st=="i");
var r0=await Promise.all([pvGx(),libPdf(),pmFonts(),pro?pmLogo(A.logo):null,on?pmQr(lk):null]),GX=r0[0],FT=r0[2],LG=r0[3],QR=r0[4];
var doc=new window.jspdf.jsPDF({unit:"mm",format:"a4",compress:true}),t=pvTot(x),W=210,H=297,mod=pro?(A.mod||1):1,FB=284;
var C=pro&&A.col?pmDark(pmHex(A.col)):(LG&&LG.col)||[11,131,120],INK=[22,33,45],MUT=[92,106,120],LIN=[222,228,233],SOFT=pmMix(C,.07),WH=[255,255,255];
var FN={t:["helvetica","normal"],b:["helvetica","bold"],h:["helvetica","bold"]};
if(FT){[["GxT",FT[0]],["GxB",FT[1]],["GxH",FT[2]]].forEach(function(f){doc.addFileToVFS(f[0]+".ttf",f[1]);doc.addFont(f[0]+".ttf",f[0],"normal")});FN={t:["GxT","normal"],b:["GxB","normal"],h:["GxH","normal"]}}
var set=function(f,s,c){doc.setFont(FN[f][0],FN[f][1]);doc.setFontSize(s);doc.setTextColor(c[0],c[1],c[2])},fill=function(c){doc.setFillColor(c[0],c[1],c[2])},line=function(c,w){doc.setDrawColor(c[0],c[1],c[2]);doc.setLineWidth(w)};
var T=function(s,px,py,f,z,c,al){set(f,z,c);doc.text(pmTxt(s),px,py,al?{align:al}:undefined)};
var P=function(s,px,py,w,f,z,c,lh,mx){set(f,z,c);var l=doc.splitTextToSize(pmTxt(s),w);if(mx&&l.length>mx){l=l.slice(0,mx);l[mx-1]=l[mx-1].replace(/.{2}$/,"")+"\u2026"}l.forEach(function(q,i){doc.text(q,px,py+i*lh)});return py+l.length*lh};
var fit=function(s,w,f,z,min){set(f,z,INK);while(z>min&&doc.getTextWidth(pmTxt(s))>w){z-=.5;doc.setFontSize(z)}return z};
var logo=function(px,py,mw,mh,al){if(!LG)return 0;var k=Math.min(mw/LG.w,mh/LG.h),w=LG.w*k,h=LG.h*k;doc.addImage(LG.url,"PNG",al=="c"?px+(mw-w)/2:px,al=="c"?py+(mh-h)/2:py,w,h);return h};
var who=[A.ind,A.pi?"P.IVA "+A.pi:"",A.tel,A.em].filter(Boolean),til=x.val?pmDate(x.d,x.val):"",tit=x.ti||"Preventivo per i lavori richiesti",L=14,R=196,y=16,top=18,col=function(){};
if(mod==1){var lh=logo(L,13,86,36);if(!LG){var z1=fit(A.n||"Preventivo",100,"h",24,13);T(A.n||"Preventivo",L,22,"h",z1,C);lh=12}
var yy=17;if(LG&&A.n){T(A.n,R,yy,"b",11.5,INK,"right");yy+=5.4}who.forEach(function(l){set("t",9,MUT);doc.splitTextToSize(pmTxt(l),78).forEach(function(q){doc.text(q,R,yy,{align:"right"});yy+=4.5})});
y=Math.max(13+lh,yy-3)+9;fill(C);doc.rect(L,y,R-L,1.1,"F");y+=13;
y=P(tit,L,y,R-L,"h",23,INK,9,3)+1;
var cw=(R-L)/3,bx=y;fill(SOFT);doc.roundedRect(L,bx,R-L,25,3,3,"F");
T("Preparato per",L+6,bx+7.5,"t",8.5,MUT);var ny=P(x.cn||"-",L+6,bx+13,cw+16,"b",11.5,INK,4.8,2);if(x.ctel||x.cem)P(x.ctel||x.cem,L+6,ny+.3,cw+16,"t",8.5,MUT,4,1);
T("Preventivo n.",L+cw+32,bx+7.5,"t",8.5,MUT);T(x.num,L+cw+32,bx+13,"b",11.5,INK);T("del "+itD(x.d),L+cw+32,bx+18.1,"t",8.5,MUT);
if(til){T("Valido fino al",L+cw*2+20,bx+7.5,"t",8.5,MUT);T(til,L+cw*2+20,bx+13,"b",fit(til,cw-24,"b",11.5,8),C)}y=bx+33}
if(mod==2){fill(C);doc.rect(0,0,W,60,"F");fill(pmDark(C.map(function(v){return v*.8})));doc.triangle(W,0,W,60,W-54,60,"F");
if(LG){fill(WH);var k2=Math.min(82/LG.w,30/LG.h),pw=Math.max(LG.w*k2,24)+10,ph=LG.h*k2+8;ph=Math.max(ph,20);doc.roundedRect(L,9,pw,ph,3.5,3.5,"F");logo(L+5,13,pw-10,ph-8,"c")}else T(A.n||"Preventivo",L,24,"h",fit(A.n||"Preventivo",104,"h",26,13),WH);
var y2=16;if(LG&&A.n){T(A.n,R,y2,"b",11.5,WH,"right");y2+=5.4}who.forEach(function(l){set("t",9,WH);doc.splitTextToSize(pmTxt(l),74).forEach(function(q){doc.text(q,R,y2,{align:"right"});y2+=4.5})});
T("Preventivo n. "+x.num+" del "+itD(x.d),L,54,"b",10.5,WH);
fill(INK);doc.rect(0,60,W,23,"F");T("Totale IVA inclusa",R,67.5,"t",9,[205,214,222],"right");T(pmEur(t.tot),R,77.5,"h",24,WH,"right");
T("Preparato per",L,67.5,"t",9,[205,214,222]);T(x.cn||"-",L,75,"b",fit(x.cn||"-",60,"b",12.5,8),WH);if(til){T("Valido fino al",84,67.5,"t",9,[205,214,222]);T(til,84,75,"b",12.5,WH)}
y=P(tit,L,96,R-L,"h",21,INK,8.4,3)+1}
if(mod==3){L=78;var bar=function(){fill(SOFT);doc.rect(0,0,67,H,"F");fill(C);doc.rect(0,0,67,2.2,"F")};col=bar;bar();
var sy=14;if(LG){sy+=logo(6,sy,55,50)+9}else{sy=P(A.n||"Preventivo",6,24,55,"h",19,C,7.6,4)+4}
if(LG&&A.n)sy=P(A.n,6,sy,55,"b",11,INK,4.8,3)+.6;who.forEach(function(l){sy=P(l,6,sy,55,"t",8.6,MUT,4.3)});
sy+=6;[["Preparato per",[x.cn||"-"],[x.ctel,x.cem]],["Preventivo n.",[x.num],["del "+itD(x.d)]],["Valido fino al",[til],[]]].forEach(function(b){if(!b[1][0])return;line(pmMix(C,.35),.3);doc.line(6,sy,61,sy);sy+=6;T(b[0],6,sy,"t",8.6,MUT);sy+=5.2;sy=P(b[1][0],6,sy,55,"b",11,b[0]=="Valido fino al"?C:INK,4.8,4);b[2].filter(Boolean).forEach(function(s){sy=P(s,6,sy,55,"t",8.6,MUT,4.2,2)});sy+=4});
T("Preventivo",L,24,"b",12,C);y=P(tit,L,35,R-L,"h",tit.length>70?17:24,INK,tit.length>70?7:9.6,6)+3}
var tw=R-L,hs=x.r.some(function(r){return r.sc>0}),nar=mod==3,rows=x.r.map(function(r){return[pmTxt(r.n)+(nar||!hs||!r.sc?(nar?"\n"+numIt(r.q)+" "+r.u+" \u00d7 "+pmEur(r.p)+(r.sc?", sconto "+numIt(r.sc)+"%":"")+", IVA "+r.iv+"%":""):"\nSconto "+numIt(r.sc)+"%"),numIt(r.q)+" "+r.u,pmEur(r.p),r.iv+"%",pmEur(r2(r.q*r.p*(1-r.sc/100)))]});
if(nar)rows=rows.map(function(r){return[r[0],r[4]]});
var np0=1;doc.autoTable({startY:y,head:[nar?["Lavori e materiali","Importo"]:["Lavori e materiali","Quantit\u00e0","Prezzo","IVA","Importo"]],body:rows,theme:"plain",margin:{left:L,right:W-R,top:top,bottom:H-FB+8},rowPageBreak:"avoid",
styles:{font:FN.t[0],fontStyle:"normal",fontSize:9.6,cellPadding:{top:2.7,bottom:2.7,left:mod==2?4:nar?0:2,right:mod==2?4:nar?0:2},textColor:INK,overflow:"linebreak",valign:"middle"},
headStyles:mod==2?{font:FN.b[0],fontStyle:FN.b[1],fillColor:C,textColor:255,fontSize:9}:{font:FN.b[0],fontStyle:FN.b[1],textColor:C,fontSize:9},alternateRowStyles:mod==2?{fillColor:[244,247,249]}:{},
columnStyles:nar?{1:{halign:"right",cellWidth:32,font:FN.b[0],fontStyle:FN.b[1]}}:{0:{font:FN.b[0],fontStyle:FN.b[1]},1:{halign:"right",cellWidth:26},2:{halign:"right",cellWidth:29},3:{halign:"right",cellWidth:16},4:{halign:"right",cellWidth:32,font:FN.b[0],fontStyle:FN.b[1]}},
didParseCell:function(d){if(d.section=="head"&&d.column.index>0)d.cell.styles.halign="right"},
willDrawCell:function(d){if(d.section=="body"&&d.column.index===0){d.cell._ls=d.cell.text;d.cell.text=[]}},
didDrawCell:function(d){var c=d.cell;if(d.section=="body"&&d.column.index===0&&c._ls){var ls=c._ls,ex=nar||(hs&&x.r[d.row.index]&&x.r[d.row.index].sc)?1:0;if(ex&&nar){var full=ls.join("\n"),q=numIt(x.r[d.row.index].q)+" "+x.r[d.row.index].u+" \u00d7 ";for(var i=ls.length-1;i>0;i--)if(ls[i].indexOf(q.slice(0,Math.min(q.length,ls[i].length)))===0){ex=ls.length-i;break}}
var h=ls.length*4.05,cy=c.y+(c.height-h)/2+3.1,cx=c.x+(mod==2?4:nar?0:2);ls.forEach(function(s,i){var sub=i>=ls.length-ex;T(s,cx,cy+i*4.05,sub?"t":"b",sub?8.4:9.6,sub?MUT:INK)})}
if(mod!=2&&d.column.index===d.table.columns.length-1){line(d.section=="head"?C:LIN,d.section=="head"?.5:.25);doc.line(L,c.y+c.height,R,c.y+c.height)}},
willDrawPage:function(){if(doc.getNumberOfPages()>np0){np0=doc.getNumberOfPages();col()}}});
y=doc.lastAutoTable.finalY+5;var page=function(){doc.addPage();np0=doc.getNumberOfPages();col();y=top+2},need=function(h){if(y+h>FB-2)page()};
var tx=R-(nar?72:78),th=(t.g.length+1)*5.6+17;need(th);
var rw=function(a,b){T(a,tx,y+3,"t",9.6,MUT);T(b,R-(mod==3?0:5),y+3,"b",9.6,INK,"right");y+=5.6};rw("Imponibile",pmEur(t.imp));t.g.forEach(function(z){rw("IVA "+z.iv+"%",pmEur(z.t))});y+=2;
if(mod==3){line(C,.6);doc.line(tx,y,R,y);T("Totale",tx,y+9.5,"b",11.5,INK);T(pmEur(t.tot),R,y+10,"h",fit(pmEur(t.tot),50,"h",22,12),C,"right")}else{fill(mod==2?INK:C);doc.roundedRect(tx-5,y,R-tx+5,14,3,3,"F");T("Totale",tx,y+9,"b",11.5,WH);T(pmEur(t.tot),R-5,y+9.6,"h",fit(pmEur(t.tot),50,"h",20,12),WH,"right")}y+=22;
if(x.no){need(16);T("Condizioni",L,y,"b",10.5,INK);y+=5.4;set("t",9,MUT);doc.splitTextToSize(pmTxt(x.no),tw).forEach(function(l){if(y>FB-6){page();y+=3}T(l,L,y,"t",9,MUT);y+=4.5});y+=4}
if(x.st=="a"){need(24);fill(pmMix([22,130,84],.1));doc.roundedRect(L,y,tw,19,3,3,"F");T("Preventivo accettato",L+7,y+8,"h",14,[18,110,72]);T([x.an?"Confermato da "+x.an:"",x.ans?"il "+itD(new Date(x.ans).toLocaleDateString("sv")):""].filter(Boolean).join(" "),L+7,y+14,"t",9.5,INK);y+=25}
else{var bh=on?42:29;need(bh);if(FB-4-(y+bh)>14&&FB-4-(y+bh)<60&&doc.getNumberOfPages()==1)y=FB-4-bh;
if(on){fill(mod==3?SOFT:pmMix(C,.1));doc.roundedRect(L,y,tw,33,4,4,"F");var qx=R-32,qw=qx-L-12;
T("Confermare \u00e8 semplice",L+7,y+9.5,"h",nar?14:16,INK);P(nar?"Tocchi il pulsante o inquadri il codice con il telefono.":"Tocchi il pulsante, o inquadri il codice con la fotocamera del telefono.",L+7,y+15,qw,"t",9,INK,4.2,2);
fill(C);var bw=nar?54:60;doc.roundedRect(L+7,y+(nar?21.5:19.5),bw,9.4,2.6,2.6,"F");T("Accetta il preventivo",L+7+bw/2,y+(nar?27.6:25.6),"b",10.5,WH,"center");doc.link(L+7,y+(nar?21.5:19.5),bw,9.4,{url:lk});
if(QR){fill(WH);doc.roundedRect(qx,y+3,27,27,2,2,"F");var n=QR.getModuleCount(),s=23/n;fill([15,20,28]);for(var a=0;a<n;a++)for(var b=0;b<n;b++)if(QR.isDark(a,b)){var e=b;while(e+1<n&&QR.isDark(a,e+1))e++;doc.rect(qx+2+b*s,y+5+a*s,s*(e-b+1)+.01,s+.01,"F");b=e}doc.link(qx,y+3,27,27,{url:lk})}y+=37}
else{T("Per accettazione",L,y+3,"b",10.5,INK);P("Per confermare basta firmare qui sotto e rimandare il documento"+(A.tel?", oppure chiamare il "+A.tel:"")+".",L,y+8.5,tw,"t",9,MUT,4.2,2);y+=21}
line([150,162,173],.25);var sl=nar?34:50;T(on?"Oppure su carta. Data":"Data",L,y+4,"t",8.6,MUT);var d0=L+(on?33:9);doc.line(d0,y+4.4,d0+(nar?22:32),y+4.4);T("Firma",d0+(nar?25:36),y+4,"t",8.6,MUT);doc.line(d0+(nar?34:46),y+4.4,R,y+4.4);y+=8}
var np=doc.getNumberOfPages();for(var pg=1;pg<=np;pg++){doc.setPage(pg);var fx=nar?L:14;if(GX){try{doc.addImage(GX,"PNG",fx,286,5,5,"gxl")}catch(e){}}set("t",7.8,MUT);doc.textWithLink("Preventivo creato con Giornex, l'app per artigiani",fx+7,289.6,{url:"https://giornex.com/?ref=pdf"});if(np>1)T("Pagina "+pg+" di "+np,R,289.6,"t",7.8,MUT,"right")}
doc.setProperties({title:"Preventivo "+x.num,author:A.n||"",creator:"Giornex"});
var name=(opt.demo?"Prova-"+PMOD[mod-1][0]:"Preventivo-"+x.num.replace(/[^\w-]/g,"")+(x.cn?"-"+x.cn.replace(/[^\w ]/g,"").trim().replace(/\s+/g,"-").slice(0,30):""))+".pdf",blob=doc.output("blob"),f=null;try{f=new File([blob],name,{type:"application/pdf"})}catch(e){}return{blob:blob,name:name,file:f}};

window.GxPdf={make:function(x,az,pro,link){PRO=pro;LK=link;return pvPdfMake(x,{az:az})},logo:pmLogo,dark:pmDark,hex:pmHex,str:pmStr,save:function(o){var a=document.createElement("a"),u=URL.createObjectURL(o.blob);a.href=u;a.download=o.name;document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(u)},60000)}};
})();
