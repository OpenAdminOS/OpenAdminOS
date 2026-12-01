---
status: published
title: "How I went from clicking through the Intune portal to asking in plain language"
seo_title: "From the Intune portal to natural language"
slug: "from-the-intune-portal-to-natural-language"
description: "How I use plain language, a local Microsoft Graph cache, and focused model context to answer Intune and Entra questions."
author: "Ugur Koc"
published_at: "2026-12-01"
updated_at: "2026-12-01"
primary_keyword: "natural language Intune queries"
secondary_keywords:
  - "Microsoft Graph local cache"
  - "Intune and Entra administration"
  - "local LLMs for Microsoft 365 admins"
linkedin_angle: "I used to spend about ten minutes clicking through the Intune portal for an answer. When I asked the same question in plain language, it took 203 seconds, about three and a half minutes."
---

# How I went from clicking through the Intune portal to asking in plain language

I used to look for answers by clicking through the Intune and Entra portals. These days, I usually start by typing the question in plain language. Here's how I got there.

## It starts with a question

I have a question in my head and I need an answer. Where do I look?

I used to open the portal and click through blades and overviews until I found what I needed. Sometimes the information was buried across several screens. Sometimes I got to the end and was still missing a piece. Now I start by asking the question as I'd ask another admin.

## A local cache and a sprinkle of magic

I query Microsoft Graph and cache the data locally. In a large environment, I filter the results and select the objects and fields I need. Then I give the model that context and ask it to work out the answer.

Here's a real one. I asked:

> List all devices in Entra that don't have the BitLocker key backed up. Cross-verify with policies in Intune.

In the portal, that's about ten minutes of jumping between Entra devices, Intune device records and compliance policies. With natural language, AI, a bit of Microsoft Graph and a sprinkle of magic, it took 203 seconds.

The answer was a short table of devices with their encryption state, compliance state and last sync, a cross-check against the Intune compliance policy that targets BitLocker, and a bottom line. The bottom line was honest about the gaps too: most devices had no encryption data in Intune at all, and to answer the backup question properly it needed the BitLocker recovery key data connected. That's exactly the kind of thing I'd want to know before trusting the answer.

![OpenAdminOS Chat answering the BitLocker question: a table of devices with user, encryption state, compliance and last sync, followed by a cross-check against the Intune BitLocker compliance policy and a bottom line.](/blog/images/from-the-intune-portal-to-natural-language/bitlocker-query-example.webp "The answer in OpenAdminOS, from my test tenant. Open the image for the full-size screenshot.")

## What happens to the data?

The real problem is what happens to your data when you use AI. With OpenAdminOS, we solved that.

First, you can use a local LLM, so the data and prompts stay on your device. And let's be honest: most of the questions you have can be answered easily by focusing only on the context that matters for that question. The app helps with that by pinpointing the data needed to answer it.

Second, the app redacts sensitive information automatically. If you don't want to use a local LLM and would rather use Claude Code or Codex, the app redacts sensitive information for you.

So even when the AI reasons on top of your company's sensitive data, it still doesn't know:

- Your username
- Your device name
- Which certificates are on your devices
- Which scripts are running
- Which remediation scripts are running
- Whether you have passkeys enabled

The AI can't know any of that, but it can still give you a logical answer from the context it has, on top of the data you allow it to reason on.

## Where this is going

This is where everything is going. AI is a very efficient assistant. It's like someone you can point at something and let work. It comes back with two or three sentences, and you're done. You can answer almost any question that way.

I think this is where every IT admin will end up. It's the easiest way to handle and get information.

## Related reading

- Trust model: `/trust-model`
- LLM providers: `/llm-providers`
- Why run agents on your own device?: `/blog/why-run-microsoft-365-ai-agents-on-your-own-device`
- Microsoft Graph and agents: `/blog/microsoft-graph-and-ai-agents`

## LinkedIn draft

I used to click through the Intune and Entra portals to answer a question. Now I ask it in plain language, use the relevant data from my local Microsoft Graph cache, and get two or three sentences back. One question that would take about ten minutes in the portal took 203 seconds, about three and a half minutes.
