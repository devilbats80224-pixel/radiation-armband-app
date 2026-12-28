import {readFileSync} from 'node:fs';
const assets=new Map([['manifest.webmanifest','application/manifest+json'],['fabhub-icon-180.png','image/png'],['fabhub-icon-192.png','image/png'],['fabhub-icon-512.png','image/png']]);
function exactIconRoute(route,root){
 const req=route.request();
 if(req.method()!=='GET'||req.isNavigationRequest())return null;
 for(const [name,contentType] of assets)if(req.url()===new URL(name,root).href)return route.fulfill({status:200,contentType,body:readFileSync(new URL('../site/'+name,import.meta.url))});
 return null;
}
export {exactIconRoute};
