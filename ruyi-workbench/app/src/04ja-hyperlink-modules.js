// Ruyi HyperLink: the module table.
// A module says which tools of a component start, query and stop work, where its files lie, what counts as its main
// file and which clock it uses. The core (every *-hyperlink-* file) only reads this table. Built-in modules register
// themselves with add() from their own file. A component from the toolbox hands in the same facts as data in the
// `hyperlink` field of its registration. No script of a component is ever run, and a declaration never lowers a
// permission: tiers, grants and privacy rules are decided elsewhere and do not look at it.
// Scripts that bundle a component with the workbench read this number from the source to see that this host waits for
// every tool a component describes. Raise it only when a declaration or a tool description starts to mean something else.
const RUYI_HYPERLINK_CONTRACT = 1;
const RuyiHyperLinkModules=(()=>{
  const schema='ruyi.hyperlink.v1', contract=RUYI_HYPERLINK_CONTRACT;
  const token=/^[a-z][a-z0-9_.-]{0,47}$/;
  const kinds=['video','image','audio','model','text','data'];
  const roles=['submit','status','cancel','info'];
  const plain=v=>!!v && typeof v==='object' && !Array.isArray(v);
  const extensions={
    video:'mp4 m4v mov mkv webm avi',audio:'wav mp3 m4a flac ogg aac opus',image:'png jpg jpeg webp gif bmp',
    model:'glb gltf fbx obj usd usda usdc usdz blend bvh npz stl ply',text:'txt srt vtt md csv tsv'
  };
  const byExtension=new Map(Object.entries(extensions).flatMap(([kind,list])=>list.split(' ').map(ext=>[ext,kind])));
  const byType={subtitle:'text',transcript:'text',report:'data',animation:'model',mesh:'model',scene:'model',speech:'audio',sound:'audio',music:'audio'};
  // What a general card needs to know about a file. The module may name its own types.
  function kindOf(module,artifact) {
    const type=typeof artifact?.type==='string'?artifact.type:'';
    if (module?.types && Object.hasOwn(module.types,type)) return module.types[type];
    const first=type.split('.')[0];
    if (kinds.includes(first)) return first;
    if (Object.hasOwn(byType,first)) return byType[first];
    const ext=/\.([a-z0-9]{1,8})$/i.exec(typeof artifact?.path==='string'?artifact.path:'');
    return ext && byExtension.get(ext[1].toLowerCase()) || 'data';
  }

  // ---- built-in modules ----
  const definitions=new Map(), built=new Map();
  let kit;
  function add(id,define) {
    if (!token.test(id) || definitions.has(id)) throw Error('hyperlink module '+id);
    definitions.set(id,define);
  }
  // The core hands its helpers to a module here. A module reaches the core through them and the core never names one.
  function start(helpers) { kit=helpers; built.clear(); }
  function builtin(id) {
    if (!definitions.has(id)) return null;
    if (!built.has(id)) {
      const own=definitions.get(id)(kit), given={component:null,kind:null,panel:null,halves:['files']};
      for (const key of Object.keys(given)) own[key]??=given[key];
      built.set(id,complete(Object.assign(own,{id,source:'builtin'})));
    }
    return built.get(id);
  }
  // Whatever a module does not say itself it takes from the general behaviour (04jc). The object stays the same one, so
  // a module can hand itself on.
  function complete(module) {
    Object.setPrototypeOf(module,kit.general);
    module.tools=new Map(Object.entries(module.tools||{}).map(([name,tool])=>[name,Object.freeze({name,...tool})]));
    module.server=module.kind==='mcp'?'toolbox-'+module.component:'';
    for (const role of ['status','cancel','info']) module[role+'Tool']=withRole(module,role)?.name||null;
    return module;
  }

  // ---- declarations ----
  // Every fault is collected, so one look at the settings page names all of them.
  function reader() {
    const errors=[], warnings=[];
    const fail=(field,code,message)=>{ errors.push({field,code,message}); };
    const odd=(value,names,at)=>{
      for (const key of Object.keys(value)) if (!names.includes(key)) warnings.push({field:(at?at+'.':'')+key.slice(0,60),code:'unknown_field',
        message:'This field is not known and has no effect.'});
    };
    const list=(value,at,rule,max,code,what,min=1)=>{
      if (!Array.isArray(value) || value.length<min || value.length>max) { fail(at,code,'Use a list of '+min+' to '+max+' '+what+'.'); return []; }
      const good=[];
      for (const [i,x] of value.entries()) {
        if (typeof x!=='string' || !rule.test(x)) fail(at+'['+i+']',code,'This is not a valid name for one of the '+what+'.');
        else if (!good.includes(x)) good.push(x);
      }
      return good;
    };
    return {errors,warnings,fail,odd,list};
  }
  const toolName=/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/, argument=/^[A-Za-z_][A-Za-z0-9_]{0,47}$/;
  // One tool, in a registration or in the `_meta` of the live tool list.
  function tool(value,at,{fail,odd}) {
    if (!plain(value)) { fail(at,'role','Describe the tool with an object such as {"role":"submit"}.'); return null; }
    if (!roles.includes(value.role)) { fail(at+'.role','role','role must be one of '+roles.join(', ')+'.'); return null; }
    odd(value,['role','gpu','cpu','paid','network','key','id','wait'],at);
    const out={role:value.role};
    for (const flag of ['gpu','paid','network']) if (value[flag]!==undefined) {
      if (typeof value[flag]!=='boolean') fail(at+'.'+flag,'flag',flag+' must be true or false.');
      else if (value.role!=='submit' && value[flag]) fail(at+'.'+flag,'flag',flag+' belongs to a tool with role submit.');
      else if (value[flag]) out[flag]=true;
    }
    for (const [name,only] of [['key','submit'],['id','query'],['wait','status']]) if (value[name]!==undefined) {
      if (typeof value[name]!=='string' || !argument.test(value[name])) fail(at+'.'+name,'argument',name+' must be the name of an argument of this tool.');
      else if (only==='submit' ? value.role!=='submit' : only==='status' ? value.role!=='status' : !['status','cancel'].includes(value.role))
        fail(at+'.'+name,'argument',name+' has no meaning for a tool with role '+value.role+'.');
      else out[name]=value[name];
    }
    if (['status','cancel'].includes(value.role)) out.id ||= 'id';
    if (value.cpu!==undefined) {
      const {argument:name,value:word}=plain(value.cpu)?value.cpu:{};
      if (!value.gpu || typeof name!=='string' || !argument.test(name) || typeof word!=='string' || !word || word.length>40)
        fail(at+'.cpu','argument','cpu names the argument and value that keep a GPU tool on the processor, such as {"argument":"device","value":"cpu"}.');
      else out.cpu={argument:name,value:word};
    }
    return out;
  }
  const inside=(outer,inner)=>{ const rel=path.relative(outer,inner); return !rel || !rel.startsWith('..') && !path.isAbsolute(rel); };
  const real=p=>{ try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
  function studio(value,component,{fail}) {
    if (typeof value!=='string' || !path.isAbsolute(value) || value.length>1000 || /[\0\r\n]/.test(value) || /^[\\/]{2}/.test(value)) {
      fail('studio','studio','studio must be the full path of a folder on this computer.');
      return '';
    }
    const folder=real(value);
    // Files of a studio can be shown and downloaded, so it must not cover the private data of the workbench or a whole home.
    if (path.parse(folder).root===folder || inside(folder,real(paths.data)) || inside(real(paths.data),folder) || inside(folder,real(os.homedir()))) {
      fail('studio','studio','studio must be a folder of its own. A drive, the home folder and the data folder of the workbench are not allowed.');
      return '';
    }
    return path.resolve(value);
  }
  function parse(component) {
    const value=component.hyperlink, r=reader(), {fail,odd,list}=r;
    if (definitions.has(component.id) || component.id==='video') fail('id','id','The component id '+component.id+' belongs to the workbench itself. Give the component another id.');
    if (component.kind!=='mcp') fail('schema','schema','Only components with kind mcp can take part.');
    if (!plain(value)) fail('schema','schema','hyperlink must be an object with schema 1.');
    if (r.errors.length) return {errors:r.errors,warnings:[]};
    if (value.schema!==1) fail('schema','schema','schema must be 1.');
    odd(value,['schema','studio','tools','files','clock','checks'],'');
    const out={id:component.id,source:'declared',component:component.id,kind:'mcp',name:component.name,version:component.version,panel:null,graded:true,input:true,words:true,tools:{}};
    if (!plain(value.tools) || !Object.keys(value.tools).length || Object.keys(value.tools).length>32) fail('tools','tools','List 1 to 32 tools of the component.');
    else {
      for (const [name,row] of Object.entries(value.tools)) {
        const at='tools.'+name.slice(0,64);
        if (!toolName.test(name)) { fail(at,'tools','This is not a valid tool name.'); continue; }
        const good=tool(row,at,r);
        if (good) out.tools[name]=good;
      }
      const count=role=>Object.values(out.tools).filter(t=>t.role===role).length;
      if (!count('submit') && !r.errors.length) fail('tools','tools','At least one tool needs role submit.');
      for (const role of ['status','cancel','info']) if (count(role)>1) fail('tools','role','Only one tool can have role '+role+'.');
      if (count('cancel') && !count('status')) fail('tools','role','A component that can stop work also needs a tool with role status.');
    }
    if (value.files!==undefined || value.studio!==undefined) {
      const folder=studio(value.studio,component,r);
      out.studio=()=>folder;
    }
    out.halves=['tasks'];
    if (value.files!==undefined) {
      if (!plain(value.files)) fail('files','files','files must be an object with roots and master.');
      else {
        odd(value.files,['roots','master','preview'],'files');
        out.files={roots:list(value.files.roots,'files.roots',/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/,4,'path','folder names inside studio'),
          master:list(value.files.master,'files.master',token,8,'type','file types'),
          preview:value.files.preview===undefined?[]:list(value.files.preview,'files.preview',token,8,'type','file types',0)};
        out.halves.push('files');
      }
    }
    if (value.clock!==undefined) {
      const {unit,fps}=plain(value.clock)?value.clock:{};
      if (unit==='ms') out.clock={unit};
      else if (unit==='frames' && Number.isFinite(fps) && fps>0 && fps<=240) out.clock={unit,fps};
      else fail('clock','clock','clock is {"unit":"ms"} or {"unit":"frames","fps":24}.');
    }
    out.integrity=['artifact_integrity'];
    if (value.checks!==undefined) {
      if (!plain(value.checks)) fail('checks','checks','checks must be an object with a list called integrity.');
      else {
        odd(value.checks,['integrity'],'checks');
        if (value.checks.integrity!==undefined) out.integrity=list(value.checks.integrity,'checks.integrity',token,8,'checks','check names');
      }
    }
    return r.errors.length?{errors:r.errors,warnings:r.warnings}:{errors:[],warnings:r.warnings,module:complete(out)};
  }
  // The registry hands out the same component objects for two seconds, then reads the files again.
  const parsed=new WeakMap();
  function declared(component) {
    if (component?.hyperlink===undefined || owner(component)) return null;
    if (!parsed.has(component)) parsed.set(component,parse(component));
    return parsed.get(component);
  }
  // The built-in module that speaks for this component, if there is one.
  function owner(component) {
    for (const id of definitions.keys()) {
      const module=builtin(id);
      if (module.component && module.component===component.id && module.kind===component.kind) return module;
    }
    return null;
  }

  // ---- tools a component describes itself ----
  // A tool list entry may carry `_meta: {"ruyi.hyperlink/tool": {"role":"submit","gpu":true}}`. A new tool of a known
  // component is then waited for and recorded without a change here. The registration may do the same in
  // hyperlink.tools. What the module already says about status, cancel and info stays.
  const metaKey='ruyi.hyperlink/tool', live=new WeakMap();
  function described(tools) {
    if (!Array.isArray(tools)) return new Map();
    if (!live.has(tools)) {
      const out=new Map(), r=reader();
      for (const row of tools.slice(0,256)) {
        const value=row?._meta?.[metaKey];
        if (value===undefined || typeof row.name!=='string' || !toolName.test(row.name)) continue;
        const before=r.errors.length, good=tool(value,'tools.'+row.name,r);
        if (good && r.errors.length===before) out.set(row.name,good);
      }
      live.set(tools,out);
    }
    return live.get(tools);
  }
  const written=new WeakMap();
  function registered(component) {
    if (!component || !plain(component.hyperlink?.tools)) return new Map();
    if (!written.has(component)) {
      const out=new Map(), r=reader();
      for (const [name,value] of Object.entries(component.hyperlink.tools).slice(0,64)) {
        const before=r.errors.length, good=toolName.test(name) && tool(value,'tools.'+name,r);
        if (good && r.errors.length===before) out.set(name,good);
      }
      written.set(component,out);
    }
    return written.get(component);
  }
  function toolOf(module,name,{component,tools}={}) {
    if (!module || typeof name!=='string') return null;
    const known=module.tools.get(name)||null;
    if (known && known.role!=='submit') return known;
    const live=described(tools).get(name), noted=module.source==='builtin'?registered(component).get(name):undefined, said=live||noted;
    if (!said || said.role!=='submit' && (known || said.role!=='info')) return known;
    const {gpu,cpu,paid,network,...rest}=known||{}, out={...rest,...said,name};
    // Money and the network: one mention is enough, and a later one without it takes nothing back.
    for (const flag of ['paid','network']) if ([known,noted,live].some(row=>row?.[flag])) out[flag]=true;
    return out;
  }
  // Names of all tools somebody described: the module, the registration or the component itself.
  const namesOf=(module,{component,tools}={})=>[...new Set([...module.tools.keys(),...described(tools).keys(),
    ...(module.source==='builtin'?registered(component).keys():[])])];
  const withRole=(module,role)=>{ for (const row of module?.tools.values()||[]) if (row.role===role) return row; return null; };

  // ---- lookups for one configuration ----
  // components: the enabled registrations. A component a declaration speaks for comes with its module or with the
  // reasons why it has none.
  function list(components) {
    const rows=[];
    for (const id of definitions.keys()) {
      const module=builtin(id);
      const component=module.component?components.find(c=>c.id===module.component && c.kind===module.kind)||null:null;
      rows.push({module,component,errors:[],warnings:[]});
    }
    for (const component of components) {
      const row=declared(component);
      if (row) rows.push({module:row.module||null,component,errors:row.errors,warnings:row.warnings});
    }
    return rows;
  }
  const find=(components,test)=>list(components).find(row=>row.module && test(row.module))||null;
  return Object.freeze({schema,contract,token,kinds,add,start,builtin,declared,owner,list,find,toolOf,namesOf,kindOf,
    ids:()=>[...definitions.keys()]});
})();
