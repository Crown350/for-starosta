/* Optional device copy. Logout always removes journal data and the preference. */
class JournalLocalCopy {
  constructor(store,key){this.store=store;this.key=key;this.enabled=false;this.pending=Promise.resolve();}
  enqueue(action){this.pending=this.pending.catch(()=>{}).then(action);return this.pending;}
  async removeKeys(keys){
    const results=await Promise.allSettled(keys.map(k=>this.store.remove(k)));
    const failed=results.find(r=>r.status==='rejected');
    if(failed)throw failed.reason;
  }
  purge(){return this.enqueue(()=>this.removeKeys([this.key,this.key+'-cloud-draft']));}
  init(){
    return this.enqueue(async()=>{
      this.enabled=(await this.store.get(this.key+'-offline'))==='1';
      if(!this.enabled)await this.removeKeys([this.key,this.key+'-cloud-draft']);
      return this.enabled;
    });
  }
  setEnabled(enabled){
    return this.enqueue(async()=>{
      const next=!!enabled;
      if(next){
        await this.store.set(this.key+'-offline','1');
        this.enabled=true;
      }else{
        this.enabled=false;
        await this.removeKeys([this.key,this.key+'-cloud-draft',this.key+'-offline']);
      }
      return this.enabled;
    });
  }
  save(snapshot){if(!this.enabled)return Promise.resolve();return this.enqueue(()=>{if(!this.enabled)return;return this.store.set(this.key+'-cloud-draft',snapshot);});}
  logout(){
    this.enabled=false;
    return this.enqueue(async()=>{
      this.enabled=false;
      await this.removeKeys([this.key,this.key+'-cloud-draft',this.key+'-offline']);
    });
  }
}
if(typeof module!=='undefined')module.exports=JournalLocalCopy;
