import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata: Metadata={title:"Dice Garden — игра с друзьями",description:"Посади свой сад, бросай кубики и соревнуйся с друзьями.",icons:{icon:"/favicon.svg"}};
export const viewport:Viewport={width:"device-width",initialScale:1,themeColor:"#f6f7f2"};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="ru"><body>{children}</body></html>}
