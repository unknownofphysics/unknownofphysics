import React from 'react';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import Hero from '../components/home/Hero';
import SuccessPrepBanner from '../components/home/SuccessPrepBanner';
import RecentCoursesSlider from '../components/home/RecentCoursesSlider';
import CourseCategoryFolders from '../components/home/CourseCategoryFolders';
import SlidingPhotoShowcase from '../components/home/SlidingPhotoShowcase';
import FeaturedBooksSection from '../components/home/FeaturedBooksSection';
import OfficialCommunitySection from '../components/home/OfficialCommunitySection';

export default function Home() {
  return (
    <div className="min-h-screen bg-white dark:bg-slate-950 flex flex-col transition-colors">
      <Navbar />
      <main className="flex-1">
        {/* Highlighted Headline Right Below Motivation & Directly Above Recent Courses */}
        <SuccessPrepBanner />

        {/* Immediate Top Recent Announcements Banner & Horizontal Slider */}
        <RecentCoursesSlider />

        {/* Paid & Free Course Folders (expanding Class 6 - HSC Science inside) */}
        <CourseCategoryFolders />

        {/* Bento Feature Showcase ("একজন শিক্ষার্থীর পূর্ণাঙ্গ প্রস্তুতিতে যা যা প্রয়োজন") */}
        <Hero />

        {/* Featured Books & E-Book Store Showcase */}
        <FeaturedBooksSection />

        {/* Official Facebook Group, Telegram Group & WhatsApp Channels */}
        <OfficialCommunitySection />

        {/* Continuous Multi-Row Sliding Photo Gallery Directly Above Footer */}
        <SlidingPhotoShowcase />
      </main>
      <Footer />
    </div>
  );
}
