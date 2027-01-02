const parkTitle='Parque infantil';
export function presetTitle(title){
 return /^(?:parque\s+infantil|parques\s+infantiles)$/i.test(title?.trim()) ? parkTitle : title;
}

// Replace the retired built-in preset with the user's own record in the same slot.
// Never merge or overwrite two separate custom records if both names already exist.
export async function studioPresets(base,templates,update){
 const saved=templates.filter(t=>t.settings);
 const matches=saved.filter(t=>presetTitle(t.title)===parkTitle);
 if(matches.length!==1)return [...base,...saved];
 const park=matches[0];
 let current=park;
 if(park.title!==parkTitle){
  const renamed={...park,title:parkTitle};
  current={...renamed,...await update(renamed,park)};
 }
 return [base[0],current,...base.slice(1),...saved.filter(t=>t!==park)];
}
