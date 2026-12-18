import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata: Metadata={title:"Chutixx — игра с кубиками и друзьями",description:"Накорми своего чутика, бросай кубики и соревнуйся с друзьями.",icons:{icon:"/favicon.svg"}};
export const viewport:Viewport={width:"device-width",initialScale:1,themeColor:"#fff9e9"};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="ru"><body>{children}</body></html>}
