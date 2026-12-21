/** Recipe memory when automatic persistence is off. Never edits image files. */
export function createPhotoEdits(storage: {load(path:string):Promise<unknown>;save(path:string,value:Record<string,unknown>):Promise<unknown>}, enabled:()=>boolean) {
  const memory=new Map<string,Record<string,unknown>>();
  return {
    has:(path:string)=>memory.has(path),
    async load(path:string):Promise<unknown> { return memory.has(path)?structuredClone(memory.get(path)):storage.load(path); },
    async save(path:string,value:unknown):Promise<void> {
      if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Invalid photo recipe');
      const recipe=value as Record<string,unknown>;
      if(!enabled()) { memory.set(path,structuredClone(recipe));return; }
      const prior=memory.get(path);
      await storage.save(path,recipe);
      if(memory.get(path)===prior)memory.delete(path);
    },
  };
}
