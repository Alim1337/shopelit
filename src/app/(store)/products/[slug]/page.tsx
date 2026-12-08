import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { products } from "@/db/schema";
import { and, eq, ne } from "drizzle-orm";
import ProductDetailClient from "./product-detail-client";
import type { Product } from "@/types";
import { publicProductColumns, isPublicProduct } from "@/lib/public-product";
import { sanitizeRichHtml } from "@/lib/sanitize-html";

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;

  try {
    const result = await db
      .select({
        name: products.name,
        description: products.description,
        thumbnail: products.thumbnail,
        metaTitle: products.metaTitle,
        metaDescription: products.metaDescription,
      })
      .from(products)
      // No title or description for unpublished products
      .where(and(eq(products.slug, slug), isPublicProduct))
      .limit(1);

    if (!result[0]) return { title: "Product Not Found" };

    const product = result[0];
    return {
      title: product.metaTitle || product.name,
      description:
        product.metaDescription ||
        product.description ||
        `Shop ${product.name} at ShopElite`,
      openGraph: {
        title: product.name,
        description: product.description || "",
        images: product.thumbnail ? [product.thumbnail] : [],
      },
    };
  } catch {
    return { title: "Product" };
  }
}

// Everything returned here is serialized into the page for the browser, so it
// only selects the public columns and only published products.
async function getProductPageData(slug: string) {
  try {
    const [row] = await db
      .select(publicProductColumns)
      .from(products)
      .where(and(eq(products.slug, slug), isPublicProduct))
      .limit(1);

    if (!row) return null;

    // The description is rendered as HTML in the browser: sanitise it here,
    // on the server, before it is serialized into the page.
    const product = { ...row, richDescription: sanitizeRichHtml(row.richDescription) };

    const related = product.categoryId
      ? await db
          .select(publicProductColumns)
          .from(products)
          .where(
            and(
              eq(products.categoryId, product.categoryId),
              ne(products.id, product.id),
              isPublicProduct
            )
          )
          .limit(4)
      : [];

    return { product, related };
  } catch {
    return null;
  }
}

export default async function ProductDetailPage({ params }: Props) {
  const { slug } = await params;

  const data = await getProductPageData(slug);
  if (!data) notFound();

  return (
    <ProductDetailClient
      productSlug={slug}
      initialProduct={data.product as unknown as Product}
      relatedProducts={data.related as unknown as Product[]}
    />
  );
}
