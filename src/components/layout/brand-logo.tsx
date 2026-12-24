import Image from "next/image";

/** The full SuperClean logo. White backing because its dark lettering
 *  disappears on the dark mode's surfaces. */
export function BrandLogo() {
  return (
    <Image
      src="/logo.webp"
      alt="SuperClean"
      width={800}
      height={198}
      sizes="240px"
      loading="eager"
      className="mx-auto mb-2 h-auto w-60 rounded-xl bg-white p-2"
    />
  );
}
