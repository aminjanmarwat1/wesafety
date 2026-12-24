<?php

declare(strict_types=1);

/*
 * Stage 1.3.11: the wording of the website-enquiry emails (App\Services\Mail\EnquiryMailTemplates).
 *
 * Edit the text here to change the emails; no code change is needed. Each market chooses its language with
 * ENQUIRY_EMAIL_LANGUAGE_VN / ENQUIRY_EMAIL_LANGUAGE_PK (en | vi). `overrides` can replace any part of a template
 * for one market only (for example a different subject for Pakistan).
 *
 * Placeholders, all filled by the platform (never with text typed by the website visitor):
 *   {name}      the recipient's first name          {number}    enquiry number, e.g. ENQ-000123
 *   {type}      enquiry type (in this language)     {market}    TST office: Vietnam / Pakistan
 *   {currency}  the enquiry's currency               {received}  when it arrived, in the office's local time
 *   {lead}      CRM lead number, e.g. LD-00012       {actor}     the staff member who assigned / closed / reopened it
 *   {platform}  the platform name
 *
 * Privacy rule (do not change): the visitor's name, email, phone, organisation, message and course are NEVER put in
 * an email. Recipients open the enquiry or the lead in the platform, where permissions are checked.
 *
 * `details` lists the rows shown under the text (keys of `labels`). The HTML is escaped automatically.
 */

return [
    'languages' => [
        'en' => [
            'greeting' => 'Hello {name},',
            'labels' => [
                'enquiry' => 'Enquiry', 'type' => 'Type', 'market' => 'TST office', 'currency' => 'Currency',
                'received' => 'Received', 'lead' => 'CRM lead', 'actor' => 'By',
            ],
            'markets' => ['vn' => 'Vietnam', 'pk' => 'Pakistan'],
            'time_zones' => ['vn' => 'Vietnam time', 'pk' => 'Pakistan time'],
            'date_format' => 'j M Y, H:i',
            'types' => [
                'contact' => 'Contact / general enquiry',
                'course_interest' => 'Course interest',
                'quotation' => 'Course registration / quotation',
                'callback' => 'Callback request',
                'consultant' => 'Become a consultant',
                'partner' => 'Become a partner',
                'careers_candidate' => 'HSE careers: candidate',
                'careers_employer' => 'HSE careers: employer',
                'careers_expert' => 'HSE careers: expert',
            ],
            'templates' => [
                'enquiry_received' => [
                    'subject' => 'New website enquiry {number}: {type} ({market})',
                    'heading' => 'New website enquiry',
                    'lines' => ['A new enquiry arrived from the website and is waiting to be assigned to a sales agent.'],
                    'details' => ['enquiry', 'type', 'market', 'currency', 'received'],
                    'button' => 'Open the enquiry',
                    'note' => 'For privacy, this email does not include the contact\'s details or message: open the enquiry in the platform to see them. You can turn these emails off in Settings → Notifications → Affiliates & agents.',
                ],
                'enquiry_assigned' => [
                    'subject' => 'Website enquiry {number} assigned to you as lead {lead}',
                    'heading' => 'A website enquiry was assigned to you',
                    'lines' => ['{actor} assigned website enquiry {number} to you. It is now your new CRM lead {lead}.'],
                    'details' => ['lead', 'enquiry', 'type', 'market', 'currency'],
                    'button' => 'Open the lead',
                    'note' => 'For privacy, the contact\'s details are not included in this email: you will find them on the lead in the platform.',
                ],
                'enquiry_linked' => [
                    'subject' => 'Website enquiry {number} added to your lead {lead}',
                    'heading' => 'A website enquiry was added to your lead',
                    'lines' => ['{actor} linked website enquiry {number} to your existing CRM lead {lead}, because it came from the same contact.'],
                    'details' => ['lead', 'enquiry', 'type', 'market', 'currency'],
                    'button' => 'Open the lead',
                    'note' => 'For privacy, the contact\'s details are not included in this email: you will find them on the lead in the platform.',
                ],
                'enquiry_closed' => [
                    'subject' => 'Website enquiry {number} was closed',
                    'heading' => 'Website enquiry closed',
                    'lines' => ['{actor} closed website enquiry {number}. It no longer needs to be assigned.'],
                    'details' => ['enquiry', 'type', 'market', 'actor'],
                    'button' => 'Open the enquiry',
                    'note' => 'You receive this because you handle website enquiries. You can turn these emails off in Settings → Notifications → Affiliates & agents.',
                ],
                'enquiry_reopened' => [
                    'subject' => 'Website enquiry {number} was reopened',
                    'heading' => 'Website enquiry reopened',
                    'lines' => ['{actor} reopened website enquiry {number}. It is waiting to be assigned again.'],
                    'details' => ['enquiry', 'type', 'market', 'actor'],
                    'button' => 'Open the enquiry',
                    'note' => 'You receive this because you handle website enquiries. You can turn these emails off in Settings → Notifications → Affiliates & agents.',
                ],
            ],
        ],
        'vi' => [
            'greeting' => 'Xin chào {name},',
            'labels' => [
                'enquiry' => 'Yêu cầu', 'type' => 'Loại', 'market' => 'Văn phòng TST', 'currency' => 'Tiền tệ',
                'received' => 'Nhận lúc', 'lead' => 'Khách hàng tiềm năng (CRM)', 'actor' => 'Thực hiện bởi',
            ],
            'markets' => ['vn' => 'Việt Nam', 'pk' => 'Pakistan'],
            'time_zones' => ['vn' => 'giờ Việt Nam', 'pk' => 'giờ Pakistan'],
            'date_format' => 'H:i, d/m/Y',
            'types' => [
                'contact' => 'Liên hệ / yêu cầu chung',
                'course_interest' => 'Quan tâm khóa học',
                'quotation' => 'Đăng ký khóa học / báo giá',
                'callback' => 'Yêu cầu gọi lại',
                'consultant' => 'Đăng ký làm chuyên gia tư vấn',
                'partner' => 'Đăng ký làm đối tác',
                'careers_candidate' => 'Tuyển dụng HSE: ứng viên',
                'careers_employer' => 'Tuyển dụng HSE: nhà tuyển dụng',
                'careers_expert' => 'Tuyển dụng HSE: chuyên gia',
            ],
            'templates' => [
                'enquiry_received' => [
                    'subject' => 'Yêu cầu mới từ website {number}: {type} ({market})',
                    'heading' => 'Yêu cầu mới từ website',
                    'lines' => ['Một yêu cầu mới vừa được gửi từ website và đang chờ được giao cho nhân viên kinh doanh.'],
                    'details' => ['enquiry', 'type', 'market', 'currency', 'received'],
                    'button' => 'Mở yêu cầu',
                    'note' => 'Để bảo vệ quyền riêng tư, email này không kèm thông tin liên hệ hay nội dung tin nhắn của khách: hãy mở yêu cầu trên hệ thống để xem. Bạn có thể tắt các email này trong Settings → Notifications → Affiliates & agents.',
                ],
                'enquiry_assigned' => [
                    'subject' => 'Yêu cầu {number} đã được giao cho bạn (khách hàng tiềm năng {lead})',
                    'heading' => 'Một yêu cầu từ website đã được giao cho bạn',
                    'lines' => ['{actor} đã giao yêu cầu {number} từ website cho bạn. Yêu cầu này giờ là khách hàng tiềm năng mới {lead} của bạn trong CRM.'],
                    'details' => ['lead', 'enquiry', 'type', 'market', 'currency'],
                    'button' => 'Mở khách hàng tiềm năng',
                    'note' => 'Để bảo vệ quyền riêng tư, email này không kèm thông tin liên hệ của khách: bạn có thể xem chúng trong khách hàng tiềm năng trên hệ thống.',
                ],
                'enquiry_linked' => [
                    'subject' => 'Yêu cầu {number} đã được thêm vào khách hàng tiềm năng {lead} của bạn',
                    'heading' => 'Một yêu cầu từ website đã được thêm vào khách hàng tiềm năng của bạn',
                    'lines' => ['{actor} đã gắn yêu cầu {number} từ website với khách hàng tiềm năng hiện có {lead} của bạn, vì yêu cầu đến từ cùng một người liên hệ.'],
                    'details' => ['lead', 'enquiry', 'type', 'market', 'currency'],
                    'button' => 'Mở khách hàng tiềm năng',
                    'note' => 'Để bảo vệ quyền riêng tư, email này không kèm thông tin liên hệ của khách: bạn có thể xem chúng trong khách hàng tiềm năng trên hệ thống.',
                ],
                'enquiry_closed' => [
                    'subject' => 'Yêu cầu {number} từ website đã được đóng',
                    'heading' => 'Yêu cầu từ website đã được đóng',
                    'lines' => ['{actor} đã đóng yêu cầu {number} từ website. Yêu cầu này không cần giao cho ai nữa.'],
                    'details' => ['enquiry', 'type', 'market', 'actor'],
                    'button' => 'Mở yêu cầu',
                    'note' => 'Bạn nhận được email này vì bạn phụ trách các yêu cầu từ website. Bạn có thể tắt các email này trong Settings → Notifications → Affiliates & agents.',
                ],
                'enquiry_reopened' => [
                    'subject' => 'Yêu cầu {number} từ website đã được mở lại',
                    'heading' => 'Yêu cầu từ website đã được mở lại',
                    'lines' => ['{actor} đã mở lại yêu cầu {number} từ website. Yêu cầu đang chờ được giao lại.'],
                    'details' => ['enquiry', 'type', 'market', 'actor'],
                    'button' => 'Mở yêu cầu',
                    'note' => 'Bạn nhận được email này vì bạn phụ trách các yêu cầu từ website. Bạn có thể tắt các email này trong Settings → Notifications → Affiliates & agents.',
                ],
            ],
            // The email frame around the text (the English frame is built into MailTemplates).
            'frame' => [
                'button_fallback' => 'Nếu nút không hoạt động, hãy sao chép địa chỉ này vào trình duyệt:',
                'help' => 'Cần hỗ trợ?',
                'email' => 'Email', 'phone' => 'Điện thoại', 'whatsapp' => 'WhatsApp', 'hours' => 'Giờ làm việc',
            ],
        ],
    ],
    // Per-market changes merged over the chosen language, e.g.
    //   'pk' => ['templates' => ['enquiry_received' => ['subject' => 'New Pakistan enquiry {number}']]],
    'overrides' => [
        'vn' => [],
        'pk' => [],
    ],
];
