import {getChatGPTUser,chatGPTSignInPath,chatGPTSignOutPath} from "./chatgpt-auth";
import Dashboard from "./dashboard";
export const dynamic="force-dynamic";
export default async function Page(){const user=await getChatGPTUser();const google=typeof __CHUTIXX_STANDALONE__!=="undefined"&&__CHUTIXX_STANDALONE__;return <Dashboard signedIn={!!user} signIn={google?"/auth/google?return_to=%2F":chatGPTSignInPath("/")} signOut={google?"/auth/logout?return_to=%2F":chatGPTSignOutPath("/")} authProvider={google?"Google":"ChatGPT"}/>}
