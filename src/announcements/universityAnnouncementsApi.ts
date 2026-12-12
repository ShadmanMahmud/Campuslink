import { messagesRpc } from '../messaging/messagingApi'

export type Announcement = {id:string;title:string;body:string;status:'draft'|'published'|'archived';version:number;created_at:string;published_at:string|null}
export const listAnnouncements=(signal:AbortSignal,admin=false,limit=21,id:string|null=null,search='',status='all',offset=0)=>
  messagesRpc<Announcement[]>('list_university_announcements',{p_admin:admin,p_id:id,p_search:search,p_status:status,p_limit:limit,p_offset:offset},signal)
export const saveAnnouncement=(id:string,version:number,action:string,title?:string,body?:string,reason?:string)=>
  messagesRpc<string>('save_university_announcement',{p_id:id,p_version:version,p_action:action,p_title:title??null,p_body:body??null,p_reason:reason??null})
