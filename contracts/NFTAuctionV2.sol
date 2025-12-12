// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./NFTAuctionV1.sol";

/**
 * @title NFTAuctionV2
 * @dev 升级版本的拍卖合约，添加了平台手续费功能
 */
contract NFTAuctionV2 is NFTAuctionV1 {
    // 平台手续费率（以基点为单位，100 = 1%）
    uint256 public platformFeeRate;
    
    // 平台手续费接收地址
    address public platformFeeRecipient;

    event PlatformFeeUpdated(uint256 oldRate, uint256 newRate);
    event PlatformFeeRecipientUpdated(address oldRecipient, address newRecipient);

    /**
     * @dev 初始化 V2 版本
     */
    function initializeV2(uint256 _platformFeeRate, address _platformFeeRecipient) public reinitializer(2) {
        require(_platformFeeRate <= 1000, "Fee rate too high"); // 最多 10%
        require(_platformFeeRecipient != address(0), "Invalid recipient");
        
        platformFeeRate = _platformFeeRate;
        platformFeeRecipient = _platformFeeRecipient;
    }

    /**
     * @dev 重写结束拍卖函数，添加手续费逻辑
     */
    function endAuction(uint256 auctionId) external override nonReentrant {
        Auction storage auction = auctions[auctionId];
        require(!auction.ended, "Auction already ended");
        require(
            block.timestamp >= auction.endTime || auction.highestBidder != address(0),
            "Auction not ended yet"
        );

        auction.ended = true;

        IERC721Upgradeable nft = IERC721Upgradeable(auction.nftContract);

        if (auction.highestBidder != address(0)) {
            nft.transferFrom(address(this), auction.highestBidder, auction.tokenId);

            // 计算平台手续费
            uint256 platformFee = (auction.highestBid * platformFeeRate) / 10000;
            uint256 sellerAmount = auction.highestBid - platformFee;

            if (auction.paymentToken == address(0)) {
                // 以太坊支付
                (bool success1, ) = payable(auction.seller).call{value: sellerAmount}("");
                require(success1, "Transfer to seller failed");
                
                if (platformFee > 0) {
                    (bool success2, ) = payable(platformFeeRecipient).call{value: platformFee}("");
                    require(success2, "Transfer to platform failed");
                }
            } else {
                // ERC20 代币支付
                IERC20Upgradeable token = IERC20Upgradeable(auction.paymentToken);
                require(
                    token.transfer(auction.seller, sellerAmount),
                    "Transfer to seller failed"
                );
                
                if (platformFee > 0) {
                    require(
                        token.transfer(platformFeeRecipient, platformFee),
                        "Transfer to platform failed"
                    );
                }
            }
        } else {
            nft.transferFrom(address(this), auction.seller, auction.tokenId);
        }

        emit AuctionEnded(auctionId, auction.highestBidder, auction.highestBid);
    }

    /**
     * @dev 设置平台手续费率
     */
    function setPlatformFeeRate(uint256 _platformFeeRate) external onlyOwner {
        require(_platformFeeRate <= 1000, "Fee rate too high");
        uint256 oldRate = platformFeeRate;
        platformFeeRate = _platformFeeRate;
        emit PlatformFeeUpdated(oldRate, _platformFeeRate);
    }

    /**
     * @dev 设置平台手续费接收地址
     */
    function setPlatformFeeRecipient(address _platformFeeRecipient) external onlyOwner {
        require(_platformFeeRecipient != address(0), "Invalid recipient");
        address oldRecipient = platformFeeRecipient;
        platformFeeRecipient = _platformFeeRecipient;
        emit PlatformFeeRecipientUpdated(oldRecipient, _platformFeeRecipient);
    }

    /**
     * @dev 获取合约版本
     */
    function version() external pure override returns (string memory) {
        return "2.0.0";
    }
}

