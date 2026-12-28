import { AnchorHTMLAttributes } from "react";

// next/link for the app, where a page change is just a page load.
export default function Link(props: AnchorHTMLAttributes<HTMLAnchorElement>) {
    return <a {...props} />;
}
